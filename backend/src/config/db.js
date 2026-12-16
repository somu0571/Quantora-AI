const mongoose = require('mongoose');

let connectionPromise;

mongoose.connection.on('disconnected', () => {
  console.warn('MongoDB disconnected');
  connectionPromise = null;
});

function connectDB() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error('MONGODB_URI is not defined in environment variables');
  }

  if (!connectionPromise) {
    connectionPromise = mongoose.connection.readyState === 1
      ? Promise.resolve(mongoose.connection)
      : mongoose.connect(uri)
        .then(() => {
          console.log('Connected to MongoDB');
          return mongoose.connection;
        })
        .catch((error) => {
          connectionPromise = null;
          throw error;
        });
  }

  return connectionPromise;
}

module.exports = connectDB;