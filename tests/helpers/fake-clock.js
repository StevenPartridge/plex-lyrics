class FakeClock {
  constructor() {
    this.now = 0;
    this.nextId = 1;
    this.timers = new Map();
  }

  setTimeout(callback, delay = 0) {
    const id = this.nextId++;
    this.timers.set(id, { callback, due: this.now + Number(delay), interval: 0 });
    return id;
  }

  setInterval(callback, delay = 0) {
    const id = this.nextId++;
    const interval = Number(delay);
    this.timers.set(id, { callback, due: this.now + interval, interval });
    return id;
  }

  clearTimeout(id) {
    this.timers.delete(id);
  }

  tick(milliseconds) {
    const target = this.now + milliseconds;
    while (true) {
      let nextId = null;
      let nextTimer = null;
      for (const [id, timer] of this.timers) {
        if (timer.due <= target && (!nextTimer || timer.due < nextTimer.due)) {
          nextId = id;
          nextTimer = timer;
        }
      }
      if (!nextTimer) {
        break;
      }
      this.now = nextTimer.due;
      if (nextTimer.interval > 0) {
        nextTimer.due += nextTimer.interval;
      } else {
        this.timers.delete(nextId);
      }
      nextTimer.callback();
    }
    this.now = target;
  }
}

module.exports = FakeClock;
