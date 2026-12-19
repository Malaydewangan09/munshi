import { handle } from '../server.js';

export default function vercelHandler(req, res) {
  return handle(req, res);
}
