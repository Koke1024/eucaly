const http = require('node:http');
const port = Number(process.env.PORT || 4178);
const server = http.createServer((req, res) => {
  console.log(`\x1b[32m${new Date().toLocaleTimeString()}\x1b[0m  ${req.method} ${req.url}  \x1b[32m200\x1b[0m`);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Hello from your Eucaly workspace.\n');
});
server.listen(port, '127.0.0.1', () => {
  console.log('\n  \x1b[1;32mEucaly playground\x1b[0m\n');
  console.log(`  Local:   \x1b[36mhttp://127.0.0.1:${server.address().port}\x1b[0m`);
  console.log('  Source:  server.cjs\n');
  console.log('  Ready. Open the link to send a request.\n');
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
