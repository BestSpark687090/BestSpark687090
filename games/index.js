// Load each data source on its own so one failing (404, CDN down, bad JSON)
// doesn't take the whole games page down with it. Failures fall back to empty.
async function safeImport(path, fallback) {
  try {
    const mod = await import(path);
    return mod.default ?? fallback;
  } catch (e) {
    console.warn(`Failed to load ${path}, using empty fallback`, e);
    return fallback;
  }
}

// Fetch JSON as text and tolerate sloppy upstream edits (e.g. trailing commas,
// which gn-math's zones.json has had). Falls back if it's still unparseable.
async function safeJson(url, fallback) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return JSON.parse(text.replace(/,(\s*[}\]])/g, "$1"));
    }
  } catch (e) {
    console.warn(`Failed to load ${url}, using empty fallback`, e);
    return fallback;
  }
}

const [games, brggamesRaw, zonesRaw, portedgamesRaw] = await Promise.all([
  safeImport("/games/sd/cards-data.js", []),
  safeImport("./brggames.js", { normal: [], special: [] }),
  safeJson(
    "https://cdn.jsdelivr.net/gh/freebuisness/assets@latest/zones.json",
    [],
  ),
  safeJson("/games/ports/games.json", []),
]);
const zones = Array.isArray(zonesRaw) ? zonesRaw : [];
const portedgames = Array.isArray(portedgamesRaw) ? portedgamesRaw : [];
const brggames = {
  normal: brggamesRaw?.normal ?? [],
  special: brggamesRaw?.special ?? [],
};
// idk i think i need this, idk why
window.maeExportApis_ = () => ({});
const hostname = location.hostname.split(".").slice(-2).join(".");
const isnotProxy = window.hostnamesThatarentTheProxy?.includes(hostname);
if (isnotProxy) {
  alert("Sorry, but unVPS'd websites cannot use the games section.");
  location.pathname = "/";
}
//

const COVER_URL = "/games/gn/covers";
const HTML_URL = "https://cdn.jsdelivr.net/gh/freebuisness/html@main";

function getBaseURLForPage(page) {
  if (!page || page === 1) return "/";
  return `/${page}/`;
}

function adjustHrefPath(path, page) {
  path = path.replace(/^\.\//, "").replace(/^\//, "");
  const base = getBaseURLForPage(page);
  return base.endsWith("/") ? base + path : base + "/" + path;
}

function gameUrl(encodedPath, type) {
  return `/games/${type}/` + rot13(encodedPath);
}

async function sdExists(realPath) {
  try {
    return (await fetch(gameUrl(rot13(realPath), "sd"), { method: "HEAD" })).ok;
  } catch {
    return false;
  }
}

// grabs a decoded path and fetches the path that it actually needs
// strongdog only?
async function getEmbedPath(realPath) {
  let clean = realPath
    .replace(/index\.html$/, "")
    .replace(/base\.html$/, "")
    .replace(/\.html$/, "");
  if (!clean.endsWith("/")) clean += "/";

  try {
    const res = await fetch(gameUrl(rot13(realPath), "sd"));
    if (res.ok) {
      const text = await res.text();
      const match = text.match(/embedGame\((['"])(.*?)\1,\s*(['"])(.*?)\3\)/);
      if (match) {
        const embedRealPath = new URL(
          match[2],
          "https://x/" + realPath,
        ).pathname.substring(1);
        if (await sdExists(embedRealPath))
          return gameUrl(rot13(embedRealPath), "sd");
      }
    }
  } catch (e) {
    console.warn("Failed to parse embed path", e);
  }

  for (const suffix of [
    "game/index.html",
    "game/base.html",
    "gamereal/index.html",
    "gamereal/base.html",
    "index.html",
    "base.html",
  ]) {
    const path = clean + suffix;
    if (await sdExists(path)) return gameUrl(rot13(path), "sd");
  }

  return gameUrl(rot13(realPath), "sd");
}

// game popup
function showModal(name) {
  document.getElementById("modal-title").textContent = name;
  document.getElementById("game-modal").classList.add("open");
  document.title = name + " - BestSpark Games";
}

async function openGame(name, url) {
  showModal(name);
  const frame = document.getElementById("game-frame");
  if (url.includes("brg")) {
    frame.setAttribute(
      "srcdoc",
      "<style>*{background:black;color:white;margin:-1; text-align:center;}</style><p>While your game's loading, here's the control scheme:</p><img src='./how_to_control.png' style='width:100%;height:100%;background:black;'>",
    );
  }

  const res = await fetch(url);
  if (!res.ok) {
    frame.contentDocument.open();
    frame.contentDocument.write(
      `<body style="color:#fff;font-family:sans-serif;padding:2rem">Game not found (${res.status})</body>`,
    );
    frame.contentDocument.close();
    return null;
  }
  const html = await res.text();
  frame.removeAttribute("srcdoc");
  frame.src = "about:blank";
  frame.contentDocument.open();
  frame.contentDocument.write(html);
  frame.contentDocument.close();
  return { frame, html };
}

// used for whenever opening a game not in about:blank
async function openDirectGame(name, url) {
  showModal(name);
  const frame = document.getElementById("game-frame");
  frame.removeAttribute("srcdoc");
  frame.src = url;
  return frame;
}

async function openGNGame(name, url) {
  if (
    url.startsWith("http") &&
    !url.startsWith("https://cdn.jsdelivr.net")
  ) {
    //window.open(url, "_blank");
    return;
  }
  const result = await openGame(name, url + "?t=" + Date.now());
  if (!result) return;
  const { frame, html } = result;
  // if (html.includes('ytgame.js')) {
  //   frame.contentDocument.open();
  //   frame.contentDocument.write(`<body style="color:#fff;font-family:sans-serif;padding:2rem;background:#111">This game only runs on YouTube.</body>`);
  //   frame.contentDocument.close();
  //   return;
  // }
  try {
    const style = frame.contentDocument.createElement("style");
    style.textContent = `canvas { max-width: 100% !important; max-height: 100% !important; object-fit: contain; }`;
    frame.contentDocument.head.appendChild(style);
    Object.defineProperty(frame.contentWindow.document, "hidden", {
      get: () => false,
    });
    Object.defineProperty(frame.contentWindow.document, "visibilityState", {
      get: () => "visible",
    });
  } catch {}
}

function closeModal() {
  const frame = document.getElementById("game-frame");
  frame.removeAttribute("srcdoc");
  frame.src = "about:blank";
  frame.setAttribute("srcdoc", "<h1>Loading...</h1>");
  document.getElementById("game-modal").classList.remove("open");
  document.title = "Games?";
}

function fullscreenModal(){
  const frame = document.getElementById("game-frame");
  frame.requestFullscreen().catch(function(err){
    console.error(`could not request fullscreen because ${err}`)
  })
}

document.getElementById("modal-fullscreen").addEventListener("click", fullscreenModal);
document.getElementById("modal-close").addEventListener("click", closeModal);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModal();
});

function rot13(str) {
  return str.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= "Z" ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

// goofy part incoming
function makeCard({ imgSrc, name, source, href, page, url }) {
  let imgbox = document.createElement("div");
  imgbox.classList.add("image_box");
  let img = document.createElement("img");
  img.src = imgSrc;
  img.loading = "lazy";
  let p = document.createElement("p");
  p.innerHTML = `<rot13ns>${rot13(name)}</rot13ns>`;
  imgbox.appendChild(img);
  imgbox.appendChild(p);
  let wrapper = document.createElement("div");
  wrapper.classList.add("image_box_wrapper", source);
  wrapper.dataset.name = rot13(name);
  wrapper.dataset.source = source;
  if (href != null) wrapper.dataset.href = rot13(href);
  if (page != null) wrapper.dataset.page = page;
  if (url != null) wrapper.dataset.url = url;
  wrapper.appendChild(imgbox);
  return wrapper;
}

// actually load the games
async function loadGames() {
  const gamesEl = document.querySelector(".games");
  const loadingEl = document.getElementById("games-loading");
  let searchIndex = [];
  let allEntries = [];
  const filters = { sd: true, gn: true, brg: true, ports: true };

  function applyFilters(q = "") {
    for (const { card, name, source } of searchIndex) {
      card.style.display = filters[source] && name.includes(q) ? "" : "none";
    }
  }

  function render(entries) {
    allEntries = entries;
    const seen = new Set();
    const deduped = entries.filter(({ name, source }) => {
      const key = source + ":" + name.toLowerCase().trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    deduped.sort((a, b) => a.name.localeCompare(b.name));
    const fragment = document.createDocumentFragment();
    searchIndex = [];
    for (const entry of deduped) {
      const card = makeCard(entry);
      searchIndex.push({
        card,
        name: entry.name.toLowerCase(),
        source: entry.source,
      });
      fragment.appendChild(card);
    }
    if (loadingEl) loadingEl.remove();
    gamesEl.innerHTML = "";
    gamesEl.appendChild(fragment);
    applyFilters(document.getElementById("search").value.toLowerCase().trim());
  }

  // Set entries here
  const sdEntries = games.map((game) => ({
    name: game.name,
    imgSrc: `/games/sd-img/${rot13(`${game.page != 1 && game.page != undefined ? game.page + "/" : ""}img/${game.imgSrc}`)}`,
    source: "sd",
    href: game.href,
    page: game.page,
  }));

  const gnEntries = zones
    .filter((z) => z && z.id >= 0 && z.id !== 596 && z.name && z.url)
    .map((z) => ({
      name: z.name,
      imgSrc: (z.cover ?? "").replace("{COVER_URL}", COVER_URL),
      source: "gn",
      url: z.url.replace("{HTML_URL}", HTML_URL),
    }));

  const brgEntries = brggames.normal.map((g) => ({
    name: g.name,
    imgSrc: "./brg.png",
    source: "brg",
    url: gameUrl(rot13(g.url), "brg"),
  }));

  const brgSpecialEntries = brggames.special.map((g) => ({
    name: g.name,
    imgSrc: "./brg.png",
    source: "brg",
    url: "/games/ports/brgstatic/" + g.url,
  }));

  const how_to_control = {
    name: "[!] How to Control the Retro Games",
    imgSrc: "./brg.png",
    source: "brg",
    url: "./how_to_control.html",
  };
  const bestsparkPorts = portedgames.map((g) => ({
    name: g.name,
    imgSrc: "/games/ports/" + g.image,
    source: "ports", // Temp for now
    url: "/games/ports/" + g.location,
  }));
  render([
    ...sdEntries,
    ...gnEntries,
    ...brgEntries,
    ...brgSpecialEntries,
    how_to_control,
    ...bestsparkPorts,
  ]);

  // filter between sd and gn
  for (const btn of document.querySelectorAll(".filter-btn")) {
    btn.addEventListener("click", () => {
      const source = btn.dataset.source;
      filters[source] = !filters[source];
      btn.classList.toggle("active", filters[source]);
      applyFilters(
        document.getElementById("search").value.toLowerCase().trim(),
      );
    });
  }

  document.getElementById("search").addEventListener("input", (e) => {
    applyFilters(e.target.value.toLowerCase().trim());
  });

  gamesEl.addEventListener("click", async (e) => {
    const wrapper = e.target.closest(".image_box_wrapper");
    if (!wrapper) return;
    const { name, source, href, page, url } = wrapper.dataset;
    const decodedName = rot13(name);
    if (source === "gn") {
      await openGNGame(decodedName, url);
    } else if (source === "brg") {
      await openGame(decodedName, url);
    } else if (source === "ports") {
      // Document-Isolation-Policy (set in server.js) isolates a framed page, but only in desktop Chromium 137+
      const ua = navigator.userAgentData;
      const canIsolateFrame =
        ua &&
        !ua.mobile &&
        ua.brands.some((b) => b.brand === "Chromium" && +b.version >= 137);
      if (!canIsolateFrame && (url.includes("/ggxxacpr/")||url.includes("/mbaacc/")||url.includes("sonicheroes"))) {
        // Needs cross-origin isolation (SharedArrayBuffer), which it can't get inside this page's iframe
        window.open(url);
        return;
      }
      await openDirectGame(decodedName, url);
    } else {
      const realHref = rot13(href);
      const adjusted = adjustHrefPath(
        realHref,
        page ? parseInt(page) : undefined,
      );
      const embedUrl = await getEmbedPath(adjusted.replace(/^\//, ""));
      if (embedUrl.includes("deathbyai.gg")) {
        // Specific handling cause the game basically NEEDS to be opened in a new tab. Not even in about:blank :/
        window.open(embedUrl); // I have no clue that will work correctly but oh well
      }
      showModal(decodedName);
      const frame = document.getElementById("game-frame");
      frame.removeAttribute("srcdoc");
      frame.src = embedUrl;
    }
  });
}

loadGames();
// Load a SW because of how the new SD games are handled
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./path-modify.js")
      .then((registration) => {
        console.log(
          "Service Worker registered with scope:",
          registration.scope,
        );
      })
      .catch((error) => {
        console.error("Service Worker registration failed:", error);
      });
  });
}
