// Enhanced interactive demo: visuals (particles, tilt), keyboard control and Web Audio engine sound
(function () {
  const canvas = document.getElementById('trackCanvas');
  const ctx = canvas.getContext('2d');
  const accelerateBtn = document.getElementById('accelerate');
  const difficultyEl = document.getElementById('difficulty');
  const areaEl = document.getElementById('area');
  const speedEl = document.getElementById('speed');
  const distanceEl = document.getElementById('distance');
  const muteToggle = document.getElementById('muteToggle');

  let width = canvas.width;
  let height = canvas.height;
  let car = { x: 40, y: height / 2, w: 48, h: 20, tilt: 0 };
  let speed = 0; // px per frame
  let prevSpeed = 0;
  let distance = 0;
  let particles = [];

  // Web Audio setup (created on first user interaction)
  let audioCtx = null;
  let baseOsc = null;
  let subOsc = null;
  let noiseSource = null;
  let engineFilter = null;
  let masterGain = null;
  let baseGainNode = null;
  let subGainNode = null;
  let noiseGainNode = null;
  let audioStarted = false;
  let isMuted = false;

  function createNoiseBuffer() {
    const sampleRate = audioCtx.sampleRate;
    const bufferSize = sampleRate * 2; // 2s buffer
    const buffer = audioCtx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      // white noise, a bit attenuated
      data[i] = (Math.random() * 2 - 1) * 0.5;
    }
    return buffer;
  }

  function ensureAudio() {
    if (audioStarted) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();

      // nodes
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.001; // baseline very low

      engineFilter = audioCtx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 3000;
      engineFilter.Q.value = 1;

      baseOsc = audioCtx.createOscillator();
      baseOsc.type = 'sawtooth';
      baseOsc.frequency.value = 120;
      baseGainNode = audioCtx.createGain();
      baseGainNode.gain.value = 0.02;

      subOsc = audioCtx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = 60;
      subGainNode = audioCtx.createGain();
      subGainNode.gain.value = 0.01;

      noiseSource = audioCtx.createBufferSource();
      noiseSource.buffer = createNoiseBuffer();
      noiseSource.loop = true;
      noiseGainNode = audioCtx.createGain();
      noiseGainNode.gain.value = 0.002;

      // routing: base + sub + noise -> filter -> masterGain -> destination
      baseOsc.connect(baseGainNode);
      subOsc.connect(subGainNode);
      baseGainNode.connect(engineFilter);
      subGainNode.connect(engineFilter);
      noiseSource.connect(noiseGainNode);
      noiseGainNode.connect(engineFilter);
      engineFilter.connect(masterGain);
      masterGain.connect(audioCtx.destination);

      baseOsc.start();
      subOsc.start();
      noiseSource.start();

      audioStarted = true;
    } catch (e) {
      console.warn('Audio not available:', e);
    }
  }

  function playBoostPulse() {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const g = audioCtx.createGain();
    const o = audioCtx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 600;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start(now);
    o.stop(now + 0.2);
  }

  function updateMuteUI() {
    if (!muteToggle) return;
    muteToggle.textContent = isMuted ? 'Unmute' : 'Mute';
    muteToggle.setAttribute('aria-pressed', String(!!isMuted));
  }

  function toggleMute() {
    isMuted = !isMuted;
    updateMuteUI();
    if (audioStarted && audioCtx && masterGain) {
      const now = audioCtx.currentTime;
      if (isMuted) {
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(0, now, 0.02);
      } else {
        // restore gently; the animation loop will drive target to appropriate value
        masterGain.gain.setTargetAtTime(0.001, now, 0.06);
      }
    }
  }

  if (muteToggle) {
    muteToggle.addEventListener('click', () => {
      // ensure audio is started before toggling so we can control gain
      ensureAudio();
      toggleMute();
    });
  }

  // keyboard shortcut: 'm' toggles mute
  window.addEventListener('keydown', (e) => {
    if (e.key && e.key.toLowerCase() === 'm') {
      // don't intercept if typing into input/select
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      ensureAudio();
      toggleMute();
    }
  });

  function getDifficultyMultiplier() {
    const d = difficultyEl.value;
    return d === 'easy' ? 0.85 : d === 'hard' ? 1.35 : 1.0;
  }

  function applyAreaStyle() {
    const area = areaEl.value;
    if (area === 'desert') {
      ctx.canvas.style.background = '#2c1a00';
    } else if (area === 'space') {
      ctx.canvas.style.background = '#001028';
    } else {
      ctx.canvas.style.background = '#031226';
    }
  }

  // accelerate: impulse scaled by difficulty
  function accelerate() {
    ensureAudio();
    speed += 0.9 * getDifficultyMultiplier();
    speed = Math.min(speed, 16);
    playBoostPulse();
    // raise engine volume briefly
    if (engineGain) {
      engineGain.gain.cancelScheduledValues(audioCtx.currentTime);
      engineGain.gain.setValueAtTime(0.02, audioCtx.currentTime);
    }
  }

  accelerateBtn.addEventListener('click', () => {
    accelerate();
  });

  // keyboard support: space to accelerate
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      accelerate();
    }
  });

  difficultyEl.addEventListener('change', () => {});
  areaEl.addEventListener('change', applyAreaStyle);

  function spawnParticle(x, y, speedFactor) {
    particles.push({ x, y, vx: -1.5 - speedFactor, vy: (Math.random() - 0.5) * 0.6, life: 40 + Math.random() * 40 });
  }

  function drawTrack() {
    ctx.clearRect(0, 0, width, height);

    // subtle moving gradient background to suggest motion
    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0, 'rgba(3,18,38,0.9)');
    grad.addColorStop(1, 'rgba(2,6,30,0.9)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // draw lane with a subtle parallax offset
    const parallax = (distance / 40) % 40;
    ctx.fillStyle = '#073b55';
    ctx.fillRect(0, height * 0.25, width, height * 0.5);

    // lane markers (moving)
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 3;
    for (let i = -40 + parallax; i < width + 40; i += 80) {
      ctx.beginPath();
      ctx.moveTo(i, height / 2 - 3);
      ctx.lineTo(i + 40, height / 2 - 3);
      ctx.stroke();
    }

    // draw particles (speed trails)
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 1;
      const alpha = Math.max(0, p.life / 80);
      ctx.fillStyle = `rgba(255,107,107,${alpha * 0.9})`;
      ctx.fillRect(p.x, p.y, 6, 2);
      if (p.life <= 0) particles.splice(i, 1);
    }

    // draw car with tilt
    ctx.save();
    const cx = car.x + car.w / 2;
    const cy = car.y;
    ctx.translate(cx, cy);
    ctx.rotate(car.tilt);
    // car body
    ctx.fillStyle = '#ff6b6b';
    roundRect(ctx, -car.w / 2, -car.h / 2, car.w, car.h, 4, true, false);
    // wheels
    ctx.fillStyle = '#111';
    ctx.fillRect(-car.w / 2 + 6, car.h / 2 - 5, 12, 6);
    ctx.fillRect(car.w / 2 - 18, car.h / 2 - 5, 12, 6);
    ctx.restore();
  }

  // helper: rounded rect
  function roundRect(ctx, x, y, w, h, r, fill, stroke) {
    if (typeof r === 'undefined') r = 5;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }

  function step() {
    // friction / drag scaled by difficulty
    const friction = 0.015 * getDifficultyMultiplier();
    prevSpeed = speed;
    speed -= speed * friction;
    if (speed < 0.01) speed = 0;

    // engine audio: map speed to oscillator frequency and gain
    if (audioStarted && audioCtx) {
      const now = audioCtx.currentTime;
      // map speed to a pleasant frequency curve (log-like)
      const baseFreq = 80 + Math.min(speed * 60, 2500);
      const subFreq = Math.max(40, baseFreq * 0.48);
      baseOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
      subOsc.frequency.setTargetAtTime(subFreq, now, 0.12);

      // gain scaling: base -> mid, sub -> low rumble, noise -> subtle
      const baseTarget = Math.min(0.025 + (speed / 16) * 0.06, 0.12);
      const subTarget = Math.min(0.008 + (speed / 16) * 0.03, 0.06);
      const noiseTarget = Math.min(0.0015 + (speed / 16) * 0.012, 0.02);
      baseGainNode.gain.setTargetAtTime(baseTarget, now, 0.06);
      subGainNode.gain.setTargetAtTime(subTarget, now, 0.08);
      noiseGainNode.gain.setTargetAtTime(noiseTarget, now, 0.05);

      // master filter cutoff follows speed to add brightness with revs
      const cutoff = 800 + Math.min(speed * 450, 12000);
      engineFilter.frequency.setTargetAtTime(cutoff, now, 0.12);

      // overall master gain slight scaling
      const masterTarget = Math.min(0.001 + (speed / 16) * 0.08, 0.18);
      masterGain.gain.setTargetAtTime(masterTarget, now, 0.05);
    }

    car.x += speed;
    distance += speed;

    // spawn particles when moving quickly
    if (speed > 1.2) {
      spawnParticle(car.x - 6, car.y + 6, Math.min(speed / 4, 3));
    }

    // wrap and slight reset
    if (car.x > width - 60) {
      car.x = 40;
      distance = 0;
    }

    // tilt based on acceleration
    const accel = speed - prevSpeed;
    car.tilt = Math.max(-0.12, Math.min(0.12, accel * 0.03));

    speedEl.textContent = speed.toFixed(2);
    distanceEl.textContent = Math.floor(distance);

    drawTrack();
    requestAnimationFrame(step);
  }

  // initial setup
  function resize() {
    width = canvas.width;
    height = canvas.height;
    car.y = height / 2;
  }

  // touch / first interaction hint: required to start audio in some browsers
  function firstInteraction() {
    ensureAudio();
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    window.removeEventListener('pointerdown', firstInteraction);
    window.removeEventListener('keydown', firstInteraction);
  }

  window.addEventListener('pointerdown', firstInteraction);
  window.addEventListener('keydown', firstInteraction);
  window.addEventListener('resize', resize);
  resize();
  applyAreaStyle();
  requestAnimationFrame(step);
})();
