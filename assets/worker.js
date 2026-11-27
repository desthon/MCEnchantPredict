/** 把 simulate() 放到 worker 里跑，避免卡住界面。 */
import { simulate } from './simulate.js';

self.onmessage = async (e) => {
  const result = await simulate({
    ...e.data,
    onProgress: (done, samples) => self.postMessage({ type: 'progress', done, samples }),
    yieldToHost: () => new Promise((r) => setTimeout(r, 0)),
  });
  self.postMessage({ type: 'done', ...result });
};
