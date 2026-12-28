// A damped spring. `period` is how long one swing takes in seconds; `damping` is 1 when it settles without swinging.
export class Spring {
  constructor(value, period, damping) {
    this.value = this.target = value;
    this.velocity = 0;
    this.set(period, damping);
  }

  set(period, damping) {
    const w = (2 * Math.PI) / period;
    this.stiffness = w * w;
    this.drag = 2 * damping * w;
  }

  // Returns true while it is still moving.
  step(dt) {
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += (this.stiffness * (this.target - this.value) - this.drag * this.velocity) * h;
      this.value += this.velocity * h;
    }
    if (Math.abs(this.target - this.value) < 0.0004 && Math.abs(this.velocity) < 0.0015) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// Follows v freely near zero, and ever less as it nears the limit.
export const soften = (v, limit) => limit * Math.tanh(v / limit);
