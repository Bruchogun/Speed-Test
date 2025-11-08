const sqlite3 = require('sqlite3').verbose();

class Database {
  constructor(dbPath = './speedtest.db') {
    this.dbPath = dbPath;
    this.db = null;
  }

  async init() {
    return new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(this.dbPath, (err) => {
        if (err) {
          console.error('Database connection error:', err);
          reject(err);
        } else {
          console.log('Connected to SQLite database');
          this.createTables().then(resolve).catch(reject);
        }
      });
    });
  }

  async createTables() {
    return new Promise((resolve, reject) => {
      this.db.run(`
        CREATE TABLE IF NOT EXISTS speed_tests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          provider TEXT NOT NULL,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          download_mbps REAL,
          upload_mbps REAL,
          latency_ms REAL,
          jitter_ms REAL,
          ping_ms REAL,
          status TEXT,
          error_message TEXT,
          test_config TEXT
        )
      `, (err) => {
        if (err) reject(err);
        else {
          console.log('Database tables ready');
          resolve();
        }
      });
    });
  }

  async saveResult(provider, results, config = {}) {
    return new Promise((resolve, reject) => {
      this.db.run(`
        INSERT INTO speed_tests (
          provider, download_mbps, upload_mbps, latency_ms, 
          jitter_ms, ping_ms, status, error_message, test_config
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        provider,
        results.download || null,
        results.upload || null,
        results.latency || null,
        results.jitter || null,
        results.ping || null,
        results.status || 'completed',
        results.error || null,
        JSON.stringify(config)
      ], function(err) {
        if (err) reject(err);
        else resolve({ id: this.lastID });
      });
    });
  }

  async getAllResults(limit = 50) {
    return new Promise((resolve, reject) => {
      this.db.all(`
        SELECT * FROM speed_tests 
        ORDER BY timestamp DESC 
        LIMIT ?
      `, [limit], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  async getLatestByProvider() {
    return new Promise((resolve, reject) => {
      this.db.all(`
        SELECT provider, 
               download_mbps, 
               upload_mbps, 
               latency_ms, 
               jitter_ms, 
               ping_ms,
               status,
               timestamp
        FROM speed_tests t1
        WHERE timestamp = (
          SELECT MAX(timestamp) 
          FROM speed_tests t2 
          WHERE t2.provider = t1.provider
        )
        ORDER BY provider
      `, [], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  async getProviderStats(provider) {
    return new Promise((resolve, reject) => {
      this.db.get(`
        SELECT 
          provider,
          COUNT(*) as test_count,
          AVG(download_mbps) as avg_download,
          MAX(download_mbps) as max_download,
          MIN(download_mbps) as min_download,
          AVG(upload_mbps) as avg_upload,
          AVG(latency_ms) as avg_latency,
          AVG(jitter_ms) as avg_jitter
        FROM speed_tests
        WHERE provider = ? AND status = 'completed'
        GROUP BY provider
      `, [provider], (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  }

  close() {
    return new Promise((resolve, reject) => {
      if (this.db) {
        this.db.close((err) => {
          if (err) reject(err);
          else {
            console.log('Database connection closed');
            resolve();
          }
        });
      } else {
        resolve();
      }
    });
  }
}

module.exports = Database;