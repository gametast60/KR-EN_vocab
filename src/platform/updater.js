(function (root) {
  'use strict';
  function create({ serviceWorker, flush, onState, reload, storage, timeout = 120000 }) {
    let running = null;
    const key = 'five_stage_update_pending';
    function bounded(promise) {
      let timer;
      return Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(Error('ใช้เวลานานกว่าปกติ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง')),
            timeout,
          );
        }),
      ]).finally(() => clearTimeout(timer));
    }
    function status(worker) {
      return new Promise((resolve, reject) => {
        const channel = new root.MessageChannel();
        const timer = setTimeout(() => {
          channel.port1.close();
          reject(Error('ติดต่อระบบอัปเดตไม่ได้ กรุณาลองอีกครั้ง'));
        }, 5000);
        channel.port1.onmessage = (e) => {
          clearTimeout(timer);
          channel.port1.close();
          resolve(e.data);
        };
        worker.postMessage({ type: 'UPDATE_STATUS' }, [channel.port2]);
      });
    }
    async function verify() {
      const expected = storage.getItem(key);
      if (!expected) return false;
      storage.removeItem(key);
      if (!serviceWorker?.controller) throw Error('ยังเปิดเวอร์ชันใหม่ไม่สำเร็จ');
      const actual = await status(serviceWorker.controller);
      if (actual.revision !== expected) throw Error('เวอร์ชันที่เปิดยังไม่ตรงกับอัปเดต');
      return true;
    }
    async function perform() {
      const cleanups = [];
      try {
        onState('checking');
        if (!serviceWorker) throw Error('เบราว์เซอร์นี้ไม่รองรับการอัปเดตออฟไลน์');
        if (root.navigator?.onLine === false) throw Error('ขณะนี้ออฟไลน์ เชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง');
        const reg = await bounded(serviceWorker.getRegistration());
        if (!reg) throw Error('ระบบอัปเดตยังไม่พร้อม กรุณาเปิดแอปผ่าน HTTPS แล้วลองอีกครั้ง');
        let worker = reg.waiting || reg.installing;
        const message = (e) => {
          if (e.source === worker && e.data?.type === 'UPDATE_PROGRESS')
            onState('downloading', e.data);
        };
        serviceWorker.addEventListener('message', message);
        cleanups.push(() => serviceWorker.removeEventListener('message', message));
        const found = () => {
          worker = reg.installing || worker;
          if (worker) onState('downloading');
        };
        reg.addEventListener('updatefound', found);
        cleanups.push(() => reg.removeEventListener('updatefound', found));
        if (!worker) {
          await bounded(reg.update());
          worker = reg.waiting || reg.installing;
        }
        if (!worker) {
          onState('current');
          return;
        }
        if (worker.state === 'installing') {
          onState('downloading');
          worker.postMessage({ type: 'UPDATE_STATUS' });
          await bounded(
            new Promise((resolve, reject) => {
              const check = () => {
                if (worker.state === 'redundant')
                  reject(Error('ดาวน์โหลดอัปเดตไม่สำเร็จ กรุณาลองอีกครั้ง'));
                else if (worker.state !== 'installing') resolve();
              };
              worker.addEventListener('statechange', check);
              cleanups.push(() => worker.removeEventListener('statechange', check));
              check();
            }),
          );
        }
        const info = await status(worker);
        if (info.phase === 'failed') throw Error('ดาวน์โหลดอัปเดตไม่สำเร็จ กรุณาลองอีกครั้ง');
        onState('activating');
        await bounded(flush());
        storage.setItem(key, info.revision);
        await bounded(
          new Promise((resolve, reject) => {
            const check = () => {
              if (serviceWorker.controller === worker) resolve();
              else if (worker.state === 'redundant')
                reject(Error('เปิดเวอร์ชันใหม่ไม่สำเร็จ กรุณาลองอีกครั้ง'));
            };
            serviceWorker.addEventListener('controllerchange', check);
            worker.addEventListener('statechange', check);
            cleanups.push(() => {
              serviceWorker.removeEventListener('controllerchange', check);
              worker.removeEventListener('statechange', check);
            });
            worker.postMessage({ type: 'ACTIVATE_UPDATE' });
            check();
          }),
        );
        reload();
      } catch (error) {
        storage.removeItem(key);
        onState('error', { message: error.message });
      } finally {
        cleanups.forEach((fn) => fn());
      }
    }
    function run() {
      if (running) return running;
      running = perform().finally(() => {
        running = null;
      });
      return running;
    }
    return { run, verify };
  }
  root.FiveStageUpdater = { create };
})(typeof window !== 'undefined' ? window : globalThis);
