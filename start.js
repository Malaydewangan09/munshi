import http from 'node:http';
import { PORT } from './config.js';
import { handle } from './handler.js';

const server = http.createServer((req, res) => handle(req, res));
server.listen(PORT, () => console.log(`listening on :${PORT}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
