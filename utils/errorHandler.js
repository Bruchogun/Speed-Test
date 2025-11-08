class SpeedTestError extends Error {
  constructor(message, provider, originalError = null) {
    super(message);
    this.name = 'SpeedTestError';
    this.provider = provider;
    this.originalError = originalError;
    this.timestamp = new Date().toISOString();
  }

  toJSON() {
    return {
      name: this.name,
      message: this.message,
      provider: this.provider,
      timestamp: this.timestamp,
      originalError: this.originalError ? this.originalError.message : null
    };
  }
}

class ErrorHandler {
  static handle(error, provider, context = '') {
    if (error instanceof SpeedTestError) {
      console.error(`[${provider}] ${context}: ${error.message}`);
      return error;
    }
    
    const wrappedError = new SpeedTestError(
      `${context}: ${error.message}`,
      provider,
      error
    );
    
    console.error(`[${provider}] ${context}:`, error.message);
    
    return wrappedError;
  }

  static async retry(fn, retries = 3, delay = 1000, provider = 'Unknown') {
    for (let i = 0; i < retries; i++) {
      try {
        return await fn();
      } catch (error) {
        if (i === retries - 1) {
          throw this.handle(error, provider, `Failed after ${retries} attempts`);
        }
        console.warn(`[${provider}] Attempt ${i + 1} failed, retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  static createDefaultResult(provider, error) {
    return {
      provider,
      download: null,
      upload: null,
      latency: null,
      jitter: null,
      ping: null,
      status: 'error',
      error: error.message,
      timestamp: new Date().toISOString()
    };
  }
}

module.exports = { ErrorHandler, SpeedTestError };