import { createServer } from 'node:http';

const statusByRoute = new Map([
  ['/healthz', 200],
  ['/website', 200],
  ['/api', 204],
  ['/jobs', 503],
]);

const port = Number(process.env.PORT ?? 8080);
createServer((request, response) => {
  response.writeHead(statusByRoute.get(request.url) ?? 404);
  response.end();
}).listen(port, '0.0.0.0', () => {
  console.log(`Demo endpoints listening on port ${port}`);
});
