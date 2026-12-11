import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
const data = readFileSync('resume.pdf');
const srv = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(data);
});
srv.listen(8799, '127.0.0.1', () => console.log('serving on 8799'));
