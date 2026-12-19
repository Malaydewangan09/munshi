import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSchemaErrors } from '../schema.js';

const schema = {
  type: 'object',
  properties: { status: { type: 'string', enum: ['ok', 'ask'] }, steps: { type: 'array', items: { type: 'string' } } },
  required: ['status'],
};

test('accepts a valid answer', () => assert.deepEqual(findSchemaErrors(schema, { status: 'ok', steps: ['a'] }), []));
test('flags a missing required field', () => assert.match(findSchemaErrors(schema, {})[0], /status is missing/));
test('flags a value outside the enum', () => assert.match(findSchemaErrors(schema, { status: 'maybe' })[0], /one of/));
test('flags a wrong type inside an array', () => assert.match(findSchemaErrors(schema, { status: 'ok', steps: [1] })[0], /steps\[0\]/));
