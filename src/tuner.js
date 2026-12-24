// Live tuning panel ([t] in a level). Sliders edit CONFIG directly so you can feel changes instantly.
// "copy values" puts the current numbers on the clipboard to paste back into config.js.
// Note: personality overrides in CONFIG.personalities still win over these base sheep values.

const SLIDERS = [
  ['music', 'harpLowpass', 300, 8000, 50, 'harp tone (Hz)'],
  ['music', 'harpVolume', 0, 1.5, 0.05, 'harp volume'],
  ['camera', 'minDist', 6, 40, 1, 'cam closest'],
  ['camera', 'maxDist', 15, 60, 1, 'cam farthest'],
  ['camera', 'padding', 0, 15, 0.5, 'cam padding'],
  ['camera', 'stalkZoom', 0.5, 1, 0.05, 'cam stalk zoom'],
  ['camera', 'panRate', 0.2, 8, 0.1, 'cam pan speed'],
  ['camera', 'zoomInRate', 0.1, 5, 0.1, 'cam push-in speed'],
  ['camera', 'zoomOutRate', 0.1, 8, 0.1, 'cam pull-out speed'],
  ['camera', 'includePen', 0, 1, 1, 'cam keep pen'],
  ['dog', 'maxSpeed', 4, 20, 0.5, 'dog speed'],
  ['dog', 'response', 1, 20, 0.5, 'dog snappiness'],
  ['dog', 'stalkSpeed', 0, 3, 0.05, 'stalk below m/s'],
  ['dog', 'stalkCalm', 0.1, 1, 0.05, 'stalk calming'],
  ['wary', 'perBark', 0, 1, 0.05, 'wariness per bark'],
  ['wary', 'decay', 0.01, 0.5, 0.01, 'wariness fade/s'],
  ['wary', 'radiusBoost', 0, 2, 0.05, 'wary: radius +'],
  ['wary', 'fleeBoost', 0, 2, 0.05, 'wary: flee +'],
  ['wary', 'speedBoost', 0, 1, 0.05, 'wary: speed +'],
  ['bark', 'cooldown', 0, 2, 0.05, 'bark cooldown'],
  ['bark', 'radius', 3, 20, 0.5, 'bark radius'],
  ['bark', 'impulse', 0, 20, 0.5, 'bark push'],
  ['bark', 'scatterDeg', 0, 90, 1, 'bark scatter°'],
  ['bark', 'spookTime', 0, 4, 0.1, 'spook time'],
  ['sheep', 'fleeRadius', 2, 16, 0.25, 'flee radius'],
  ['sheep', 'wFlee', 0, 80, 1, 'flee strength'],
  ['sheep', 'wCoh', 0, 3, 0.05, 'cohesion'],
  ['sheep', 'wAli', 0, 4, 0.05, 'alignment'],
  ['sheep', 'wSep', 0, 40, 0.5, 'separation'],
  ['sheep', 'sepDist', 0.6, 4, 0.1, 'personal space'],
  ['sheep', 'maxSpeed', 1, 12, 0.1, 'sheep run speed'],
  ['sheep', 'spookedSpeed', 1, 15, 0.1, 'spooked speed'],
  ['sheep', 'grazeSpeed', 0, 3, 0.05, 'amble speed'],
  ['sheep', 'calmDrag', 0, 8, 0.1, 'calm drag'],
  ['sheep', 'fenceDist', 0.5, 5, 0.25, 'fence distance'],
  ['sheep', 'wFence', 0, 40, 1, 'fence dislike'],
  ['sheep', 'cornerDist', 0.5, 7, 0.25, 'corner distance'],
  ['sheep', 'wCorner', 0, 40, 1, 'corner dislike'],
];

export function buildTuner(CONFIG, getGame) {
  // Skip any slider whose setting is missing (e.g. a stale cached config.js) instead of crashing.
  const SL = SLIDERS.filter(([grp, key]) => CONFIG[grp] && CONFIG[grp][key] !== undefined);
  const el = document.createElement('div');
  el.id = 'tuner';
  el.className = 'hidden';
  el.innerHTML = `<div class="tuner-head">tuning <span>[t] close</span></div>` +
    SL.map(([grp, key, min, max, step, label], i) => `
      <label><span>${label}</span>
        <input type="range" min="${min}" max="${max}" step="${step}" data-i="${i}" value="${CONFIG[grp][key]}">
        <output>${CONFIG[grp][key]}</output></label>`).join('') +
    `<button id="tuner-cam"></button> <button id="tuner-copy">copy values</button> <button id="tuner-wolf">spawn wolf</button>`;
  document.body.appendChild(el);

  // Keep clicks on the panel from also barking.
  el.addEventListener('pointerdown', (e) => e.stopPropagation());

  el.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const [grp, key] = SL[Number(inp.dataset.i)];
      CONFIG[grp][key] = Number(inp.value);
      inp.nextElementSibling.textContent = inp.value;
      getGame().flock?.forEach((s) => s.refreshConfig());
    });
  });

  const camBtn = el.querySelector('#tuner-cam');
  const syncCam = () => { camBtn.textContent = CONFIG.camera.dynamic ? 'camera: dynamic [v]' : 'camera: fixed [v]'; };
  syncCam();
  camBtn.addEventListener('click', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v' })));

  el.querySelector('#tuner-copy').addEventListener('click', () => {
    const out = {};
    for (const [grp, key] of SL) (out[grp] ||= {})[key] = CONFIG[grp][key];
    const text = JSON.stringify(out, null, 2);
    navigator.clipboard?.writeText(text);
    console.log(text);
    el.querySelector('#tuner-copy').textContent = 'copied';
    setTimeout(() => (el.querySelector('#tuner-copy').textContent = 'copy values'), 1200);
  });
  el.querySelector('#tuner-wolf').addEventListener('click', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' })));

  return {
    toggle() { el.classList.toggle('hidden'); },
    sync: syncCam,
    hide() { el.classList.add('hidden'); },
    onRebuild() { /* values persist across restarts on purpose */ },
  };
}
