import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 4000);
createApp().listen(port, '127.0.0.1', () => {
  console.log(`Send webhooks to http://localhost:${port}/in/anything`);
  console.log(`Read them on    http://localhost:${port}`);
});
