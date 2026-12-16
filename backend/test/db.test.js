const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');

test('reuses the in-flight MongoDB connection promise', async () => {
  const originalConnect = mongoose.connect;
  const originalUri = process.env.MONGODB_URI;
  const hadUri = Object.prototype.hasOwnProperty.call(process.env, 'MONGODB_URI');
  let connectCalls = 0;
  let resolveConnection;

  process.env.MONGODB_URI = 'mongodb://example.test/quantora';
  mongoose.connect = () => {
    connectCalls += 1;
    return new Promise((resolve) => {
      resolveConnection = resolve;
    });
  };

  try {
    const firstConnection = connectDB();
    const secondConnection = connectDB();

    assert.strictEqual(secondConnection, firstConnection);
    assert.equal(connectCalls, 1);
    resolveConnection(mongoose);
    await firstConnection;
  } finally {
    mongoose.connect = originalConnect;
    if (hadUri) {
      process.env.MONGODB_URI = originalUri;
    } else {
      delete process.env.MONGODB_URI;
    }
  }
});
