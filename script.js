"use strict";

const ASSETS = {
  player: "player.png",
  enemy: "enemy.png",
};

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d", { alpha: false });

const scoreText = document.getElementById("scoreText");
const timerText = document.getElementById("timerText");
const healthText = document.getElementById("healthText");
const healthFill = document.getElementById("healthFill");
const menuScreen = document.getElementById("menuScreen");
const gameOverScreen = document.getElementById("gameOverScreen");
const finalScoreText = document.getElementById("finalScoreText");
const finalTimeText = document.getElementById("finalTimeText");
const startButton = document.getElementById("startButton");
const restartButton = document.getElementById("restartButton");
const shootButton = document.getElementById("shootButton");
const joystick = document.getElementById("joystick");
const joystickKnob = document.getElementById("joystickKnob");

const DPR_LIMIT = 2;
const BASE_PLAYER_SIZE = 64;
const BASE_ENEMY_SIZE = 58;
const MAX_BULLETS = 90;
const MAX_ENEMIES = 140;
const MAX_PARTICLES = 260;

const images = {
  player: loadImage(ASSETS.player),
  enemy: loadImage(ASSETS.enemy),
};

const game = {
  width: 0,
  height: 0,
  dpr: 1,
  state: "menu",
  score: 0,
  bestScore: readBestScore(),
  elapsed: 0,
  lastTime: 0,
  spawnTimer: 0,
  fireTimer: 0,
  autoFireTimer: 0,
  hitPause: 0,
  shake: 0,
  flash: 0,
  stars: [],
};

const player = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  size: BASE_PLAYER_SIZE,
  radius: 25,
  speed: 360,
  health: 100,
  maxHealth: 100,
  invuln: 0,
  angle: -Math.PI / 2,
};

const input = {
  keys: new Set(),
  pointer: { x: 0, y: 0, active: false },
  shootHeld: false,
  joystick: { active: false, id: null, x: 0, y: 0, dx: 0, dy: 0 },
};

let bullets = [];
let enemies = [];
let particles = [];
let audioContext = null;

function loadImage(src) {
  const image = new Image();
  image.src = src;
  image.ready = false;
  image.addEventListener("load", () => {
    image.ready = true;
  });
  image.addEventListener("error", () => {
    image.ready = false;
  });
  return image;
}

function readBestScore() {
  try {
    return Number(localStorage.getItem("neonSurvivalBest") || 0);
  } catch {
    return 0;
  }
}

function saveBestScore(value) {
  try {
    localStorage.setItem("neonSurvivalBest", String(value));
  } catch {
    // Some mobile browsers block storage in private mode; gameplay should keep going.
  }
}

function resizeCanvas() {
  const width = Math.max(320, window.innerWidth);
  const height = Math.max(480, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, DPR_LIMIT);

  game.width = width;
  game.height = height;
  game.dpr = dpr;

  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const scale = Math.min(1.25, Math.max(0.72, width / 900));
  player.size = BASE_PLAYER_SIZE * scale;
  player.radius = player.size * 0.38;
  player.speed = 290 + 95 * scale;

  if (game.stars.length === 0) {
    createStars();
  }

  if (game.state === "menu") {
    player.x = width / 2;
    player.y = height * 0.78;
  } else {
    clampPlayer();
  }
}

function createStars() {
  const count = Math.floor(Math.min(120, Math.max(52, (game.width * game.height) / 14500)));
  game.stars = Array.from({ length: count }, () => ({
    x: Math.random() * game.width,
    y: Math.random() * game.height,
    size: Math.random() * 1.8 + 0.4,
    speed: Math.random() * 28 + 12,
    alpha: Math.random() * 0.55 + 0.22,
  }));
}

function resetGame() {
  game.state = "playing";
  game.score = 0;
  game.elapsed = 0;
  game.spawnTimer = 0;
  game.fireTimer = 0;
  game.autoFireTimer = 0;
  game.hitPause = 0;
  game.shake = 0;
  game.flash = 0;
  bullets = [];
  enemies = [];
  particles = [];

  player.x = game.width / 2;
  player.y = game.height * 0.78;
  player.vx = 0;
  player.vy = 0;
  player.health = player.maxHealth;
  player.invuln = 0;
  player.angle = -Math.PI / 2;

  menuScreen.classList.remove("active");
  gameOverScreen.classList.remove("active");
  updateHud();
}

function endGame() {
  game.state = "gameover";
  game.bestScore = Math.max(game.bestScore, game.score);
  saveBestScore(game.bestScore);
  finalScoreText.textContent = `Score ${game.score}`;
  finalTimeText.textContent = `Survived ${formatTime(game.elapsed)}`;
  gameOverScreen.classList.add("active");
  burst(player.x, player.y, "#ff5570", 44, 1.4);
  playTone(90, 0.18, "sawtooth", 0.12);
}

function update(timestamp = 0) {
  const rawDelta = (timestamp - game.lastTime) / 1000 || 0;
  game.lastTime = timestamp;
  const dt = Math.min(0.033, rawDelta);

  if (game.state === "playing") {
    stepGame(dt);
  } else {
    updateBackground(dt);
    updateParticles(dt);
  }

  render();
  requestAnimationFrame(update);
}

function stepGame(dt) {
  game.elapsed += dt;
  game.spawnTimer -= dt;
  game.fireTimer -= dt;
  game.autoFireTimer -= dt;
  game.hitPause = Math.max(0, game.hitPause - dt);
  game.shake = Math.max(0, game.shake - dt * 12);
  game.flash = Math.max(0, game.flash - dt * 3.4);
  player.invuln = Math.max(0, player.invuln - dt);

  updateBackground(dt);
  updatePlayer(dt);
  updateShooting();
  spawnEnemies(dt);
  updateBullets(dt);
  updateEnemies(dt);
  updateParticles(dt);
  updateHud();
}

function updateBackground(dt) {
  for (const star of game.stars) {
    star.y += star.speed * dt;
    if (star.y > game.height + 10) {
      star.y = -10;
      star.x = Math.random() * game.width;
    }
  }
}

function updatePlayer(dt) {
  const axis = getMovementAxis();
  const smooth = 1 - Math.pow(0.001, dt);
  const targetVx = axis.x * player.speed;
  const targetVy = axis.y * player.speed;

  player.vx += (targetVx - player.vx) * smooth;
  player.vy += (targetVy - player.vy) * smooth;
  player.x += player.vx * dt;
  player.y += player.vy * dt;

  clampPlayer();

  const target = getAimTarget();
  if (target) {
    player.angle = Math.atan2(target.y - player.y, target.x - player.x);
  } else if (Math.hypot(axis.x, axis.y) > 0.15) {
    player.angle = Math.atan2(axis.y, axis.x);
  }
}

function getMovementAxis() {
  let x = 0;
  let y = 0;

  if (input.keys.has("arrowleft") || input.keys.has("a")) x -= 1;
  if (input.keys.has("arrowright") || input.keys.has("d")) x += 1;
  if (input.keys.has("arrowup") || input.keys.has("w")) y -= 1;
  if (input.keys.has("arrowdown") || input.keys.has("s")) y += 1;

  x += input.joystick.dx;
  y += input.joystick.dy;

  const length = Math.hypot(x, y);
  if (length > 1) {
    x /= length;
    y /= length;
  }

  return { x, y };
}

function clampPlayer() {
  const margin = player.radius + 10;
  player.x = Math.min(game.width - margin, Math.max(margin, player.x));
  player.y = Math.min(game.height - margin, Math.max(game.height * 0.16, player.y));
}

function updateShooting() {
  const fireInterval = Math.max(0.09, 0.19 - game.elapsed * 0.0015);

  if (input.shootHeld && game.fireTimer <= 0) {
    shoot();
    game.fireTimer = fireInterval * 0.72;
    return;
  }

  if (game.autoFireTimer <= 0 && enemies.length > 0) {
    shoot();
    game.autoFireTimer = fireInterval;
  }
}

function getAimTarget() {
  if (input.pointer.active) {
    return input.pointer;
  }

  let closest = null;
  let closestDistance = Infinity;
  for (const enemy of enemies) {
    const dist = distanceSquared(player.x, player.y, enemy.x, enemy.y);
    if (dist < closestDistance) {
      closestDistance = dist;
      closest = enemy;
    }
  }
  return closest;
}

function shoot() {
  const target = getAimTarget();
  const angle = target ? Math.atan2(target.y - player.y, target.x - player.x) : player.angle;
  const spread = input.shootHeld ? 0.015 : 0;
  const finalAngle = angle + (Math.random() - 0.5) * spread;
  const speed = 760;
  const muzzle = player.radius * 0.92;

  if (bullets.length >= MAX_BULLETS) {
    bullets.shift();
  }

  bullets.push({
    x: player.x + Math.cos(finalAngle) * muzzle,
    y: player.y + Math.sin(finalAngle) * muzzle,
    vx: Math.cos(finalAngle) * speed,
    vy: Math.sin(finalAngle) * speed,
    radius: Math.max(4.5, player.size * 0.08),
    life: 0.95,
    damage: 34,
  });

  player.angle = finalAngle;
  game.shake = Math.min(1, game.shake + 0.08);
  spark(player.x + Math.cos(finalAngle) * muzzle, player.y + Math.sin(finalAngle) * muzzle, finalAngle);
  playTone(610 + Math.random() * 80, 0.035, "square", 0.026);
}

function spawnEnemies() {
  const difficulty = getDifficulty();
  const interval = Math.max(0.22, 1.05 - difficulty * 0.06);

  if (game.spawnTimer > 0 || enemies.length >= MAX_ENEMIES) {
    return;
  }

  game.spawnTimer = interval * (0.72 + Math.random() * 0.42);
  const batch = difficulty > 9 ? 2 : 1;

  for (let i = 0; i < batch; i += 1) {
    enemies.push(createEnemy(difficulty));
  }
}

function getDifficulty() {
  return 1 + game.elapsed / 14 + game.score / 850;
}

function createEnemy(difficulty) {
  const scale = Math.min(1.35, Math.max(0.72, game.width / 920));
  const size = BASE_ENEMY_SIZE * scale * (0.92 + Math.random() * 0.22);
  const fromTop = Math.random() > 0.22;
  const x = fromTop ? Math.random() * game.width : (Math.random() > 0.5 ? -size : game.width + size);
  const y = fromTop ? -size - Math.random() * 80 : Math.random() * game.height * 0.35;
  const speed = (58 + difficulty * 8.8 + Math.random() * 22) * scale;
  const maxHealth = 58 + difficulty * 6 + Math.random() * 18;

  return {
    x,
    y,
    vx: 0,
    vy: 0,
    size,
    radius: size * 0.38,
    speed,
    health: maxHealth,
    maxHealth,
    rot: Math.random() * Math.PI * 2,
    wobble: Math.random() * Math.PI * 2,
    contactCooldown: 0,
    value: Math.round(35 + difficulty * 4),
  };
}

function updateBullets(dt) {
  for (const bullet of bullets) {
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    bullet.life -= dt;
  }

  bullets = bullets.filter((bullet) => (
    bullet.life > 0 &&
    bullet.x > -80 &&
    bullet.x < game.width + 80 &&
    bullet.y > -90 &&
    bullet.y < game.height + 90
  ));
}

function updateEnemies(dt) {
  for (const enemy of enemies) {
    enemy.contactCooldown = Math.max(0, enemy.contactCooldown - dt);
    enemy.wobble += dt * 3;

    const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
    const wobble = Math.sin(enemy.wobble) * 0.28;
    enemy.vx = Math.cos(angle + wobble) * enemy.speed;
    enemy.vy = Math.sin(angle + wobble) * enemy.speed;
    enemy.x += enemy.vx * dt;
    enemy.y += enemy.vy * dt;
    enemy.rot = angle + Math.PI / 2;
  }

  handleCollisions();
  enemies = enemies.filter((enemy) => enemy.health > 0 && enemy.y < game.height + 170);
}

function handleCollisions() {
  for (let i = enemies.length - 1; i >= 0; i -= 1) {
    const enemy = enemies[i];

    for (let j = bullets.length - 1; j >= 0; j -= 1) {
      const bullet = bullets[j];
      const radius = enemy.radius + bullet.radius;

      if (distanceSquared(enemy.x, enemy.y, bullet.x, bullet.y) <= radius * radius) {
        enemy.health -= bullet.damage;
        bullets.splice(j, 1);
        hitSparks(bullet.x, bullet.y);
        playTone(180 + Math.random() * 80, 0.045, "triangle", 0.034);

        if (enemy.health <= 0) {
          game.score += enemy.value;
          burst(enemy.x, enemy.y, "#44f2ff", 22, enemy.size / BASE_ENEMY_SIZE);
          enemies.splice(i, 1);
          game.shake = Math.min(1.7, game.shake + 0.35);
          playTone(80 + Math.random() * 40, 0.11, "sawtooth", 0.08);
        }
        break;
      }
    }
  }

  for (let i = enemies.length - 1; i >= 0; i -= 1) {
    const enemy = enemies[i];
    const radius = enemy.radius + player.radius;

    if (distanceSquared(enemy.x, enemy.y, player.x, player.y) <= radius * radius && enemy.contactCooldown <= 0) {
      damagePlayer(13 + getDifficulty() * 0.8);
      enemy.contactCooldown = 0.72;

      const shove = Math.atan2(enemy.y - player.y, enemy.x - player.x);
      enemy.x += Math.cos(shove) * 26;
      enemy.y += Math.sin(shove) * 26;
      hitSparks(player.x, player.y, "#ff5570");
    }
  }
}

function damagePlayer(amount) {
  if (player.invuln > 0) {
    return;
  }

  player.health = Math.max(0, player.health - amount);
  player.invuln = 0.34;
  game.flash = 1;
  game.shake = 1.4;
  playTone(120, 0.08, "sawtooth", 0.075);

  if (player.health <= 0) {
    player.health = 0;
    updateHud();
    endGame();
  }
}

function updateParticles(dt) {
  for (const particle of particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= Math.pow(0.02, dt);
    particle.vy *= Math.pow(0.02, dt);
    particle.life -= dt;
    particle.alpha = Math.max(0, particle.life / particle.maxLife);
  }

  particles = particles.filter((particle) => particle.life > 0).slice(-MAX_PARTICLES);
}

function burst(x, y, color = "#44f2ff", count = 20, scale = 1) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (90 + Math.random() * 310) * scale;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: (2 + Math.random() * 5) * scale,
      color,
      life: 0.32 + Math.random() * 0.42,
      maxLife: 0.74,
      alpha: 1,
    });
  }
}

function spark(x, y, angle) {
  for (let i = 0; i < 5; i += 1) {
    const drift = angle + Math.PI + (Math.random() - 0.5) * 0.9;
    particles.push({
      x,
      y,
      vx: Math.cos(drift) * (80 + Math.random() * 120),
      vy: Math.sin(drift) * (80 + Math.random() * 120),
      radius: 2 + Math.random() * 2,
      color: "#ffe66d",
      life: 0.12 + Math.random() * 0.12,
      maxLife: 0.24,
      alpha: 1,
    });
  }
}

function hitSparks(x, y, color = "#ffe66d") {
  for (let i = 0; i < 8; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 80 + Math.random() * 180;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 1.5 + Math.random() * 3.4,
      color,
      life: 0.16 + Math.random() * 0.22,
      maxLife: 0.38,
      alpha: 1,
    });
  }
}

function render() {
  ctx.save();
  ctx.clearRect(0, 0, game.width, game.height);
  drawBackground();

  const shakeAmount = game.shake * 9;
  const shakeX = (Math.random() - 0.5) * shakeAmount;
  const shakeY = (Math.random() - 0.5) * shakeAmount;
  const driftX = (player.x - game.width / 2) * -0.018;
  const driftY = (player.y - game.height * 0.68) * -0.014;
  ctx.translate(shakeX + driftX, shakeY + driftY);

  drawParticles();
  drawBullets();
  drawEnemies();
  drawPlayer();

  ctx.restore();
  drawVignette();

  if (game.flash > 0) {
    ctx.fillStyle = `rgba(255, 64, 92, ${game.flash * 0.16})`;
    ctx.fillRect(0, 0, game.width, game.height);
  }
}

function drawBackground() {
  const gradient = ctx.createLinearGradient(0, 0, 0, game.height);
  gradient.addColorStop(0, "#05091a");
  gradient.addColorStop(0.55, "#071425");
  gradient.addColorStop(1, "#030710");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, game.width, game.height);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const star of game.stars) {
    ctx.globalAlpha = star.alpha;
    ctx.fillStyle = "#bffaff";
    ctx.fillRect(star.x, star.y, star.size, star.size * 2.6);
  }
  ctx.restore();

  const horizon = game.height * 0.22;
  ctx.save();
  ctx.strokeStyle = "rgba(68, 242, 255, 0.08)";
  ctx.lineWidth = 1;

  for (let y = horizon; y < game.height; y += 46) {
    const perspective = 1 + (y - horizon) / game.height;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(game.width, y + perspective * 18);
    ctx.stroke();
  }

  for (let x = -game.width; x <= game.width * 2; x += 78) {
    ctx.beginPath();
    ctx.moveTo(game.width / 2, horizon);
    ctx.lineTo(x, game.height);
    ctx.stroke();
  }
  ctx.restore();

  const glow = ctx.createRadialGradient(game.width / 2, game.height * 0.86, 30, game.width / 2, game.height * 0.86, game.width * 0.58);
  glow.addColorStop(0, "rgba(68, 242, 255, 0.16)");
  glow.addColorStop(1, "rgba(68, 242, 255, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, game.width, game.height);
}

function drawPlayer() {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle + Math.PI / 2);

  if (player.invuln > 0 && Math.floor(player.invuln * 28) % 2 === 0) {
    ctx.globalAlpha = 0.55;
  }

  drawGlow(0, 0, player.radius * 1.5, "rgba(68, 242, 255, 0.26)");

  if (images.player.ready) {
    drawImageCentered(images.player, player.size);
  } else {
    drawFallbackPlayer();
  }

  ctx.restore();
}

function drawEnemies() {
  for (const enemy of enemies) {
    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    ctx.rotate(enemy.rot);
    drawGlow(0, 0, enemy.radius * 1.35, "rgba(255, 85, 112, 0.18)");

    if (images.enemy.ready) {
      drawImageCentered(images.enemy, enemy.size);
    } else {
      drawFallbackEnemy(enemy.size);
    }

    const healthRatio = Math.max(0, enemy.health / enemy.maxHealth);
    if (healthRatio < 0.96) {
      ctx.rotate(-enemy.rot);
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.fillRect(-enemy.size * 0.38, -enemy.size * 0.62, enemy.size * 0.76, 4);
      ctx.fillStyle = "#ff5570";
      ctx.fillRect(-enemy.size * 0.38, -enemy.size * 0.62, enemy.size * 0.76 * healthRatio, 4);
    }

    ctx.restore();
  }
}

function drawBullets() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const bullet of bullets) {
    const angle = Math.atan2(bullet.vy, bullet.vx);
    ctx.save();
    ctx.translate(bullet.x, bullet.y);
    ctx.rotate(angle);
    const trail = ctx.createLinearGradient(-22, 0, 9, 0);
    trail.addColorStop(0, "rgba(68, 242, 255, 0)");
    trail.addColorStop(0.45, "rgba(68, 242, 255, 0.44)");
    trail.addColorStop(1, "rgba(255, 230, 109, 1)");
    ctx.fillStyle = trail;
    ctx.beginPath();
    roundedRect(-22, -bullet.radius * 0.45, 32, bullet.radius * 0.9, bullet.radius);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawParticles() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const particle of particles) {
    ctx.globalAlpha = particle.alpha;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawImageCentered(image, targetSize) {
  const ratio = image.naturalWidth / image.naturalHeight || 1;
  const width = ratio >= 1 ? targetSize : targetSize * ratio;
  const height = ratio >= 1 ? targetSize / ratio : targetSize;
  ctx.drawImage(image, -width / 2, -height / 2, width, height);
}

function drawFallbackPlayer() {
  ctx.fillStyle = "#44f2ff";
  ctx.beginPath();
  ctx.moveTo(0, -player.size * 0.46);
  ctx.lineTo(player.size * 0.34, player.size * 0.34);
  ctx.lineTo(0, player.size * 0.18);
  ctx.lineTo(-player.size * 0.34, player.size * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#f7fbff";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawFallbackEnemy(size) {
  ctx.fillStyle = "#ff5570";
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffe66d";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawGlow(x, y, radius, color) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, color);
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function roundedRect(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawVignette() {
  const vignette = ctx.createRadialGradient(
    game.width / 2,
    game.height / 2,
    game.height * 0.18,
    game.width / 2,
    game.height / 2,
    game.width * 0.72
  );
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(0, 0, 0, 0.42)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, game.width, game.height);
}

function updateHud() {
  scoreText.textContent = String(game.score);
  timerText.textContent = formatTime(game.elapsed);
  healthText.textContent = String(Math.ceil(player.health));
  const healthRatio = Math.max(0, player.health / player.maxHealth);
  healthFill.style.transform = `scaleX(${healthRatio})`;
  healthFill.style.filter = healthRatio < 0.34 ? "hue-rotate(120deg) saturate(1.35)" : "none";
}

function formatTime(value) {
  const totalSeconds = Math.max(0, Math.floor(value));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function distanceSquared(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function playTone(frequency, duration, type = "sine", volume = 0.04) {
  if (!audioContext) {
    return;
  }

  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, frequency * 0.72), now + duration);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + duration);
}

function unlockAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }

  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
}

function setPointerFromEvent(event) {
  input.pointer.x = event.clientX;
  input.pointer.y = event.clientY;
  input.pointer.active = true;
}

function resetJoystick() {
  input.joystick.active = false;
  input.joystick.id = null;
  input.joystick.dx = 0;
  input.joystick.dy = 0;
  joystickKnob.style.transform = "translate(-50%, -50%)";
}

function updateJoystick(touch) {
  const rect = joystick.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const max = rect.width * 0.36;
  const rawX = touch.clientX - centerX;
  const rawY = touch.clientY - centerY;
  const length = Math.hypot(rawX, rawY);
  const limited = Math.min(max, length);
  const angle = Math.atan2(rawY, rawX);
  const knobX = Math.cos(angle) * limited;
  const knobY = Math.sin(angle) * limited;

  input.joystick.dx = length > 8 ? knobX / max : 0;
  input.joystick.dy = length > 8 ? knobY / max : 0;
  joystickKnob.style.transform = `translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`;
}

function findTouch(touches, id) {
  return Array.from(touches).find((touch) => touch.identifier === id);
}

function bindEvents() {
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("orientationchange", () => setTimeout(resizeCanvas, 160));

  startButton.addEventListener("click", () => {
    unlockAudio();
    resetGame();
  });

  restartButton.addEventListener("click", () => {
    unlockAudio();
    resetGame();
  });

  window.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    input.keys.add(key);

    if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
      event.preventDefault();
    }

    if (key === " " || key === "enter") {
      input.shootHeld = true;
      unlockAudio();
      if (game.state === "menu") resetGame();
      if (game.state === "gameover") resetGame();
    }
  }, { passive: false });

  window.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();
    input.keys.delete(key);
    if (key === " " || key === "enter") {
      input.shootHeld = false;
    }
  });

  canvas.addEventListener("pointerdown", (event) => {
    unlockAudio();
    setPointerFromEvent(event);
    input.shootHeld = true;
    canvas.setPointerCapture?.(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    setPointerFromEvent(event);
  });

  canvas.addEventListener("pointerup", (event) => {
    input.shootHeld = false;
    input.pointer.active = false;
    canvas.releasePointerCapture?.(event.pointerId);
  });

  canvas.addEventListener("pointercancel", () => {
    input.shootHeld = false;
    input.pointer.active = false;
  });

  shootButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    unlockAudio();
    input.shootHeld = true;
    shootButton.setPointerCapture?.(event.pointerId);
  });

  shootButton.addEventListener("pointerup", (event) => {
    event.preventDefault();
    input.shootHeld = false;
    shootButton.releasePointerCapture?.(event.pointerId);
  });

  shootButton.addEventListener("pointercancel", () => {
    input.shootHeld = false;
  });

  joystick.addEventListener("touchstart", (event) => {
    event.preventDefault();
    const touch = event.changedTouches[0];
    input.joystick.active = true;
    input.joystick.id = touch.identifier;
    updateJoystick(touch);
  }, { passive: false });

  joystick.addEventListener("touchmove", (event) => {
    event.preventDefault();
    if (!input.joystick.active) return;
    const touch = findTouch(event.touches, input.joystick.id);
    if (touch) updateJoystick(touch);
  }, { passive: false });

  joystick.addEventListener("touchend", (event) => {
    const touch = findTouch(event.changedTouches, input.joystick.id);
    if (touch) resetJoystick();
  });

  joystick.addEventListener("touchcancel", resetJoystick);

  document.addEventListener("touchmove", (event) => {
    event.preventDefault();
  }, { passive: false });

  document.addEventListener("contextmenu", (event) => event.preventDefault());
}

function boot() {
  bindEvents();
  resizeCanvas();
  updateHud();
  requestAnimationFrame(update);
}

boot();
