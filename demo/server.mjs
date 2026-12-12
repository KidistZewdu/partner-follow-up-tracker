import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['/', ['index.html','text/html; charset=utf-8']],
  ['/index.html', ['index.html','text/html; charset=utf-8']],
  ['/styles.css', ['styles.css','text/css; charset=utf-8']],
  ['/app.mjs', ['app.mjs','text/javascript; charset=utf-8']],
  ['/logic.mjs', ['logic.mjs','text/javascript; charset=utf-8']],
]);

const port = Number(process.env.PORT ?? 4192);
const server = createServer(async (request, response) => {
  const route = (request.url ?? '/').split('?', 1)[0];
  const asset = assets.get(route);
  response.setHeader('X-Content-Type-Options','nosniff');
  response.setHeader('Cache-Control','no-cache');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405,{Allow:'GET, HEAD'}).end();
    return;
  }
  if (!asset) {
    response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}).end('Page not found.');
    return;
  }
  try {
    const content = await readFile(new URL('../docs/' + asset[0],import.meta.url));
    response.writeHead(200,{'Content-Type':asset[1],'Content-Length':content.length});
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(500,{'Content-Type':'text/plain; charset=utf-8'}).end('Could not load the demo.');
  }
});

server.listen(port,'127.0.0.1',() => console.log('Local demo: http://127.0.0.1:' + server.address().port + '/'));
