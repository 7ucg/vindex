// Phase-0/1-Nachweis-Frontend. In Phase 2 ersetzt durch das echte (mit dem Desktop
// geteilte) SolidJS-Frontend samt @tauri-apps/api statt withGlobalTauri.
const out = document.getElementById("out");
const invoke = () => window.__TAURI__.core.invoke;

document.getElementById("btn").addEventListener("click", async () => {
  try {
    out.textContent = await invoke()("greet", { name: "Baron" });
  } catch (e) {
    out.textContent = "Fehler: " + e;
  }
});

document.getElementById("core").addEventListener("click", async () => {
  try {
    out.textContent = await invoke()("core_probe");
  } catch (e) {
    out.textContent = "Fehler: " + e;
  }
});
