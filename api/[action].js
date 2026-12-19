import { handle } from '../handler.js';

export default function vercelHandler(req, res) {
  return handle(req, res);
}
