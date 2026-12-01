/* IndexedDB is authoritative. A small synchronous write-ahead journal protects
   accepted actions if the tab closes before its asynchronous transaction commits. */
(function (root) {
  'use strict';
  const NAME = 'five-stage-v2',
    JOURNAL = 'five_stage_journal_v2',
    HEAD = 'five_stage_revision_v2';
  const names = ['meta', 'items', 'events', 'edits', 'pending'];
  const copy = (x) => JSON.parse(JSON.stringify(x)),
    equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const request = (r) =>
    new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  const completed = (tx) =>
    new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('บันทึกฐานข้อมูลไม่สำเร็จ'));
      tx.onerror = () => {};
    });
  function patch(before, next) {
    const result = { meta: {}, maps: {} };
    for (const key of Object.keys(next))
      if (!['items', 'edits', 'pending'].includes(key) && !equal(before[key], next[key]))
        result.meta[key] = next[key];
    for (const name of ['items', 'edits', 'pending']) {
      const changes = {};
      for (const key of new Set([...Object.keys(before[name]), ...Object.keys(next[name])]))
        if (!equal(before[name][key], next[name][key])) changes[key] = next[name][key] ?? null;
      result.maps[name] = changes;
    }
    return result;
  }
  function apply(state, delta) {
    Object.assign(state, copy(delta.meta));
    for (const [name, changes] of Object.entries(delta.maps))
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) delete state[name][key];
        else state[name][key] = copy(value);
      }
    return state;
  }
  async function open(storage, { indexedDB = root.indexedDB, onError = () => {} } = {}) {
    if (!indexedDB)
      throw Error('เบราว์เซอร์นี้เปิดฐานข้อมูลไม่ได้ ข้อมูลเดิมยังอยู่ กรุณาใช้เบราว์เซอร์ที่รองรับ IndexedDB');
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      for (const name of names) req.result.createObjectStore(name);
    };
    req.onblocked = () => onError(Error('กรุณาปิดแอปแท็บอื่นแล้วโหลดใหม่เพื่อเปิดฐานข้อมูล'));
    const db = await request(req);
    db.onversionchange = () => db.close();
    async function read() {
      const tx = db.transaction(names, 'readonly'),
        done = completed(tx);
      const metaReq = tx.objectStore('meta').get('state');
      const queries = ['items', 'events', 'edits', 'pending'].map((name) => [
        name,
        request(tx.objectStore(name).getAllKeys()),
        request(tx.objectStore(name).getAll()),
      ]);
      const meta = await request(metaReq),
        state = meta ? { ...meta, items: {}, edits: {}, pending: {} } : null;
      for (const [name, keysPromise, valuesPromise] of queries) {
        const keys = await keysPromise,
          values = await valuesPromise;
        if (!state) continue;
        keys.forEach((key, n) => {
          if (name === 'events') {
            const [id, index] = key;
            if (state.items[id]) state.items[id].history[index] = values[n];
          } else state[name][key] = values[n];
        });
      }
      await done;
      return state;
    }
    async function write(next, previous, replace = false) {
      const tx = db.transaction(names, 'readwrite'),
        done = completed(tx),
        meta = tx.objectStore('meta');
      const revision = meta.get('state');
      revision.onsuccess = () => {
        if ((revision.result?.revision ?? null) !== (previous?.revision ?? null)) {
          tx.abort();
          return;
        }
        if (replace) for (const name of names) tx.objectStore(name).clear();
        const metadata = { ...next };
        delete metadata.items;
        delete metadata.edits;
        delete metadata.pending;
        meta.put(metadata, 'state');
        for (const name of ['items', 'edits', 'pending'])
          for (const key of new Set([
            ...Object.keys(previous?.[name] || {}),
            ...Object.keys(next[name]),
          ])) {
            const value = next[name][key],
              old = replace ? undefined : previous?.[name]?.[key];
            if (!replace && equal(value, old)) continue;
            if (value === undefined) {
              tx.objectStore(name).delete(key);
              if (name === 'items')
                for (let n = 0; n < (old?.history.length || 0); n++)
                  tx.objectStore('events').delete([key, n]);
              continue;
            }
            if (name === 'items') {
              tx.objectStore(name).put({ ...value, history: [] }, key);
              for (let n = 0; n < Math.max(value.history.length, old?.history.length || 0); n++) {
                if (n >= value.history.length) tx.objectStore('events').delete([key, n]);
                else if (!equal(value.history[n], old?.history[n]))
                  tx.objectStore('events').put(value.history[n], [key, n]);
              }
            } else tx.objectStore(name).put(value, key);
          }
      };
      await done;
    }
    try {
      let state = await read();
      if (!state) {
        // Read legacy data without changing/deleting the source, even on failure.
        if (storage.getItem(HEAD) !== null)
          throw Error('ไม่พบฐานข้อมูลที่เคยย้าย กรุณากู้คืนจากไฟล์สำรอง ไม่ย้อนใช้ข้อมูลเก่าอัตโนมัติ');
        const raw = storage.getItem(root.FiveStageStore.KEY),
          legacy = {};
        for (let n = 0; n < storage.length; n++) {
          const key = storage.key(n);
          legacy[key] = storage.getItem(key);
        }
        const initial = root.FiveStageStore.validate(
          raw ? JSON.parse(raw) : root.FiveStageStore.migrate(legacy, Date.now()),
        );
        await write(initial, null, true);
        state = await read();
        const canonical = (x) =>
          Array.isArray(x)
            ? x.map(canonical)
            : x && typeof x === 'object'
              ? Object.fromEntries(
                  Object.keys(x)
                    .sort()
                    .map((k) => [k, canonical(x[k])]),
                )
              : x;
        if (!equal(canonical(initial), canonical(state)))
          throw Error('ตรวจข้อมูลหลังย้ายไม่ผ่าน ต้นฉบับเดิมยังอยู่');
      }
      root.FiveStageStore.validate(state);
      const journal = () => {
        const entries = JSON.parse(storage.getItem(JOURNAL) || '[]', (key, value) => {
          if (['__proto__', 'constructor', 'prototype'].includes(key))
            throw Error('ข้อมูลรอบันทึกมีคีย์ไม่ถูกต้อง');
          return value;
        });
        if (
          !Array.isArray(entries) ||
          !entries.every(
            (e) =>
              Number.isInteger(e.baseRevision) &&
              e.baseRevision >= 0 &&
              e.nextRevision === e.baseRevision + 1 &&
              e.patch?.meta?.revision === e.nextRevision &&
              e.patch.maps &&
              Object.keys(e.patch.maps).every((k) => ['items', 'edits', 'pending'].includes(k)),
          )
        )
          throw Error('ข้อมูลรอบันทึกเสียหาย กรุณาสำรองข้อมูลดิบก่อนกู้คืน');
        return entries;
      };
      let failure = null,
        chain = Promise.resolve(),
        restoring = false;
      function prune(revision) {
        const entries = journal().filter((e) => e.nextRevision > revision);
        storage.setItem(JOURNAL, JSON.stringify(entries));
      }
      // Replay only uncommitted actions, in strict revision order.
      for (const entry of journal()) {
        if (entry.nextRevision <= state.revision) continue;
        if (entry.baseRevision !== state.revision)
          throw Error('ลำดับข้อมูลรอบันทึกไม่ตรง กรุณาสำรองข้อมูลก่อนกู้คืน');
        const next = root.FiveStageStore.validate(apply(copy(state), entry.patch));
        await write(next, state);
        state = next;
      }
      prune(state.revision);
      storage.setItem(HEAD, String(state.revision));
      function transact(mutator) {
        if (failure) throw failure;
        if (restoring) throw Error('กำลังกู้คืนข้อมูล กรุณารอสักครู่');
        if (Number(storage.getItem(HEAD)) !== state.revision)
          throw Error('ข้อมูลเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดหน้าใหม่ก่อนทำต่อ');
        const previous = state,
          next = copy(state);
        mutator(next);
        next.revision++;
        root.FiveStageStore.validate(next);
        const entry = {
          baseRevision: previous.revision,
          nextRevision: next.revision,
          patch: patch(previous, next),
        };
        // Do not update memory or acknowledge the action unless the journal succeeded.
        storage.setItem(JOURNAL, JSON.stringify([...journal(), entry]));
        try {
          storage.setItem(HEAD, String(next.revision));
        } catch (error) {
          failure = error;
          throw error;
        }
        state = next;
        chain = chain.then(async () => {
          if (failure) return;
          try {
            await write(next, previous);
            prune(next.revision);
          } catch (error) {
            failure = error;
            onError(Error('ยังย้ายรายการล่าสุดลงฐานข้อมูลไม่ได้ ข้อมูลรอบันทึกยังอยู่ กรุณาสำรองแล้วโหลดใหม่'));
          }
        });
        return copy(state);
      }
      return {
        read: () => copy(state),
        transact,
        flush: async () => {
          await chain;
          if (failure) throw failure;
        },
        backup: () => ({
          format: 'five-stage',
          version: 1,
          createdAt: new Date().toISOString(),
          data: copy(state),
        }),
        preview: root.FiveStageStore.preview,
        async restore(next) {
          if (restoring) throw Error('กำลังกู้คืนข้อมูล');
          next = copy(root.FiveStageStore.validate(next));
          restoring = true;
          try {
            await chain;
            if (failure) throw failure;
            if (Number(storage.getItem(HEAD)) !== state.revision)
              throw Error('ข้อมูลเปลี่ยนจากอีกหน้าต่าง กรุณาโหลดใหม่');
            next.revision = state.revision + 1;
            await write(next, state, true);
            state = next;
            prune(state.revision);
            storage.setItem(HEAD, String(state.revision));
            return copy(state);
          } finally {
            restoring = false;
          }
        },
        close: () => db.close(),
      };
    } catch (error) {
      db.close();
      throw error;
    }
  }
  async function raw(indexedDB = root.indexedDB) {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      for (const name of names) req.result.createObjectStore(name);
    };
    const db = await request(req);
    try {
      const tx = db.transaction(names, 'readonly'),
        done = completed(tx),
        queries = names.map((name) => [
          name,
          request(tx.objectStore(name).getAllKeys()),
          request(tx.objectStore(name).getAll()),
        ]),
        result = {};
      for (const [name, keys, values] of queries)
        result[name] = { keys: await keys, values: await values };
      await done;
      return result;
    } finally {
      db.close();
    }
  }
  async function recover(next, storage, indexedDB = root.indexedDB) {
    next = copy(root.FiveStageStore.validate(next));
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      for (const name of names) req.result.createObjectStore(name);
    };
    const db = await request(req);
    try {
      const tx = db.transaction(names, 'readwrite'),
        done = completed(tx),
        get = tx.objectStore('meta').get('state');
      get.onsuccess = () => {
        next.revision =
          Math.max(
            next.revision,
            Number.isInteger(get.result?.revision) ? get.result.revision : 0,
            Number(storage.getItem(HEAD)) || 0,
          ) + 1;
        for (const name of names) tx.objectStore(name).clear();
        const metadata = { ...next };
        delete metadata.items;
        delete metadata.edits;
        delete metadata.pending;
        tx.objectStore('meta').put(metadata, 'state');
        for (const name of ['items', 'edits', 'pending'])
          for (const [key, value] of Object.entries(next[name])) {
            if (name === 'items') {
              tx.objectStore(name).put({ ...value, history: [] }, key);
              value.history.forEach((event, n) => tx.objectStore('events').put(event, [key, n]));
            } else tx.objectStore(name).put(value, key);
          }
      };
      await done;
      storage.setItem(JOURNAL, '[]');
      storage.setItem(HEAD, String(next.revision));
    } finally {
      db.close();
    }
  }
  root.FiveStageDatabase = { open, raw, recover, NAME, JOURNAL, HEAD };
})(typeof window !== 'undefined' ? window : globalThis);
