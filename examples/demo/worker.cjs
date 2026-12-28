console.log('\x1b[35mWorker online\x1b[0m · waiting for jobs');
let n = 0;
setInterval(() => console.log(`${new Date().toLocaleTimeString()}  \x1b[32m✓\x1b[0m heartbeat ${++n} · healthy`), 3000);
