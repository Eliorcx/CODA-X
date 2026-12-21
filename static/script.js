
const $ = id => document.getElementById(id);

let folders = [];
let files = [];
let currentFolder = null;
let currentFile = null;
let toastTimer;
let runTarget = null;

async function api(url, method = "GET", body = null) {
  const options = { method, headers: {} };

  if (body !== null) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Something went wrong.");
  }

  return data;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

function notify(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    () => $("toast").classList.remove("show"),
    2600
  );
}

function animatePage(element) {
  element.classList.remove("burst");
  void element.offsetWidth;
  element.classList.add("burst");
}

function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("shade").classList.remove("show");
}

function toggleSidebar() {
  $("sidebar").classList.toggle("open");
  $("shade").classList.toggle("show");
}

function closeLanguageModal() {
  $("languageModal").hidden = true;
  runTarget = null;
  $("mainFileChoice").innerHTML = "";
}

async function refresh() {
  const data = await api("/api/data");
  folders = data.folders;
  files = data.files;
  renderSidebar();

  if (currentFolder !== null) {
    renderFolderFiles();
  }
}

function renderSidebar() {
  $("folderNav").innerHTML = folders.map(folder => `
    <button class="sideItem" onclick="openFolder(${folder.id})">
      📁 ${escapeHTML(folder.name)}
      <small>Folder</small>
    </button>
  `).join("");

  const rootFiles = files.filter(file => file.folder_id === null);

  $("fileNav").innerHTML = rootFiles.map(file => `
    <button class="sideItem" onclick="openFile(${file.id})">
      <span class="fileIcon">▤</span>${escapeHTML(file.name)}
    </button>
  `).join("");
}

function showPage(pageId) {
  ["dashboard", "folderPage", "filePage"].forEach(id => {
    $(id).hidden = id !== pageId;
  });

  animatePage($(pageId));
}

function goDashboard() {
  currentFolder = null;
  currentFile = null;

  closeLanguageModal();

  $("dashboardForm").innerHTML = "";
  $("folderForm").innerHTML = "";
  $("editorCode").value = "";
  $("runOutput").hidden = true;

  showPage("dashboard");
  closeSidebar();

  refresh().catch(e => notify(e.message));
}

function showFolderForm() {
  $("dashboardForm").innerHTML = `
    <div class="panel">
      <h3>Create Folder</h3>
      <input id="newFolderName" placeholder="Enter folder name" maxlength="100">
      <button class="primaryBtn" id="saveFolderBtn">Save</button>
    </div>`;

  $("saveFolderBtn").onclick = saveFolder;
  $("newFolderName").focus();
}

async function saveFolder() {
  try {
    await api("/api/folder", "POST", {
      name: $("newFolderName").value
    });

    $("dashboardForm").innerHTML = "";
    await refresh();
    notify("Folder saved.");
  } catch (e) {
    notify(e.message);
  }
}

function showRootFileForm() {
  $("dashboardForm").innerHTML = `
    <div class="panel">
      <h3>Create File</h3>
      <input id="newFileName" placeholder="Enter file name (example: main.py)" maxlength="100">
      <textarea id="newFileCode" placeholder="Enter your code (optional)"></textarea>
      <button class="primaryBtn" id="saveNewFileBtn">Save</button>
    </div>`;

  $("saveNewFileBtn").onclick = () => createFile(null);
  $("newFileName").focus();
}

function showFolderFileForm() {
  $("folderForm").innerHTML = `
    <div class="panel">
      <h3>Add File</h3>
      <input id="newFileName" placeholder="Enter file name (example: main.py)" maxlength="100">
      <textarea id="newFileCode" placeholder="Enter your code (optional)"></textarea>
      <button class="primaryBtn" id="saveNewFileBtn">Save</button>
    </div>`;

  $("saveNewFileBtn").onclick = () => createFile(currentFolder);
  $("newFileName").focus();
}

async function createFile(folderId) {
  try {
    const name = $("newFileName").value;
    const code = $("newFileCode").value;

    const result = await api("/api/file", "POST", {
      name,
      code,
      folder_id: folderId
    });

    $("dashboardForm").innerHTML = "";
    $("folderForm").innerHTML = "";

    await refresh();
    notify("File saved.");

    if (folderId === null) {
      openFile(result.id);
    }
  } catch (e) {
    notify(e.message);
  }
}

async function openFolder(id) {
  const folder = folders.find(x => x.id === id);
  if (!folder) return notify("Folder not found.");

  closeLanguageModal();

  currentFolder = id;
  currentFile = null;

  $("folderTitle").textContent = folder.name;
  $("folderForm").innerHTML = "";

  $("folderRunArea").innerHTML = `
    <button class="primaryBtn" id="runFolderBtn">Run Folder</button>`;

  $("runFolderBtn").onclick = () => chooseRunLanguage("folder", id);

  showPage("folderPage");
  closeSidebar();

  await refresh();
}

function renderFolderFiles() {
  const inside = files.filter(x => x.folder_id === currentFolder);

  if (!inside.length) {
    $("folderFiles").innerHTML = `
      <div class="empty">No files yet. Tap Add File to create one.</div>`;
    return;
  }

  $("folderFiles").innerHTML = inside.map(file => `
    <div class="fileCard">
      <button class="fileOpen" onclick="openFile(${file.id})">
        <strong>▤ ${escapeHTML(file.name)}</strong>
        <small>Open code file</small>
      </button>

      <div class="fileMenu">
        <button class="fileMenuButton" onclick="toggleFileOptions(event,${file.id})">☰</button>

        <div class="fileOptions" id="options-${file.id}" hidden>
          <button onclick="openFile(${file.id})">Edit Code</button>
          <button onclick="deleteFile(${file.id})">Delete File</button>
        </div>
      </div>
    </div>
  `).join("");
}

function toggleFileOptions(event, id) {
  event.stopPropagation();

  const menu = $("options-" + id);

  document.querySelectorAll(".fileOptions").forEach(x => {
    if (x !== menu) x.hidden = true;
  });

  menu.hidden = !menu.hidden;
}

async function openFile(id) {
  try {
    const file = await api("/api/file/" + id);

    closeLanguageModal();

    currentFile = id;
    currentFolder = file.folder_id;

    $("editorName").value = file.name;
    $("editorCode").value = file.code;
    $("saveStatus").textContent = "Saved file";
    $("editorLanguage").textContent = "Choose a language when you run";
    $("runOutput").hidden = true;

    showPage("filePage");
    closeSidebar();
  } catch (e) {
    notify(e.message);
  }
}

async function saveCurrent() {
  if (!currentFile) {
    throw new Error("No file is open.");
  }

  await api("/api/file/" + currentFile, "PUT", {
    name: $("editorName").value,
    code: $("editorCode").value
  });

  $("saveStatus").textContent = "Saved";
  await refresh();
}

async function deleteFile(id) {
  if (!confirm("Are you sure you want to delete this file?")) return;

  try {
    await api("/api/file/" + id, "DELETE");

    if (currentFile === id) {
      currentFile = null;
      goDashboard();
    }

    await refresh();
    notify("File deleted.");
  } catch (e) {
    notify(e.message);
  }
}

function chooseRunLanguage(type, id) {
  const modal = $("languageModal");

  if (!modal) {
    return notify("Language selector is missing.");
  }

  if (type === "file" && !currentFile) {
    return notify("Open a file before running.");
  }

  if (type === "folder") {
    const folderFiles = files.filter(x => x.folder_id === id);

    if (!folderFiles.length) {
      return notify("Add a file before running this folder.");
    }

    $("mainFileChoice").innerHTML = `
      <p>Choose the main file to start the folder project.</p>
      <select id="mainFileSelect">
        ${folderFiles.map(f => `
          <option value="${f.id}">${escapeHTML(f.name)}</option>
        `).join("")}
      </select>`;
  } else {
    $("mainFileChoice").innerHTML = "";
  }

  runTarget = { type, id };
  modal.hidden = false;
}

async function runSelected(language) {
  if (!runTarget) {
    closeLanguageModal();
    return;
  }

  const target = { ...runTarget };
  $("languageModal").hidden = true;
  $("editorLanguage").textContent =
    language === "python" ? "Python" : "JavaScript";

  if (target.type === "file") {
    try {
      await saveCurrent();

      showOutput("Running your code...", false);

      const result = await api("/api/run", "POST", {
        language,
        file_id: target.id
      });

      displayResult(result);
    } catch (e) {
      showOutput(e.message, true);
    }
  } else {
    const select = $("mainFileSelect");

    if (!select) {
      showOutput("Choose a main file first.", true);
      return;
    }

    const mainFileId = Number(select.value);

    showOutput("Running folder files...", false);

    try {
      const result = await api("/api/run", "POST", {
        language,
        folder_id: target.id,
        main_file_id: mainFileId
      });

      displayResult(result);
    } catch (e) {
      showOutput(e.message, true);
    }
  }

  runTarget = null;
  $("mainFileChoice").innerHTML = "";
}

function showOutput(message, error) {
  $("runOutput").hidden = false;

  $("runOutput").innerHTML = `
    <div class="${error ? "errorTitle" : "successTitle"}">
      ${error ? "CODA X" : "OUTPUT"}
    </div>
    <div>${escapeHTML(message)}</div>`;
}

function displayResult(result) {
  $("runOutput").hidden = false;

  const heading = result.success ? "RUN COMPLETED" : "CODE ERROR";

  const explanation = result.success ? "" : `
    <div class="errorTitle">Explanation</div>
    <div>${escapeHTML(result.explanation || "Check your code and try again.")}</div>`;

  $("runOutput").innerHTML = `
    <div class="${result.success ? "successTitle" : "errorTitle"}">${heading}</div>
    ${explanation}
    <div style="margin-top:14px">${escapeHTML(result.output || "(No output)")}</div>`;
}

// Initial setup: never show the language selector automatically.
$("languageModal").hidden = true;
$("mainFileChoice").innerHTML = "";

$("menuBtn").onclick = toggleSidebar;
$("shade").onclick = closeSidebar;
$("dashboardNav").onclick = goDashboard;
$("createFolderBtn").onclick = showFolderForm;
$("createFileBtn").onclick = showRootFileForm;
$("backDashboard").onclick = goDashboard;

$("backFromFile").onclick = () => {
  if (currentFolder !== null) {
    openFolder(currentFolder);
  } else {
    goDashboard();
  }
};

$("addFileBtn").onclick = showFolderFileForm;

$("saveBtn").onclick = async () => {
  try {
    await saveCurrent();
    notify("File saved.");
  } catch (e) {
    notify(e.message);
  }
};

$("runBtn").onclick = () => {
  if (!currentFile) {
    return notify("Save the file first.");
  }

  chooseRunLanguage("file", currentFile);
};

$("closeLanguage").onclick = closeLanguageModal;

// Clicking outside the language modal closes it.
$("languageModal").addEventListener("click", event => {
  if (event.target === $("languageModal")) {
    closeLanguageModal();
  }
});

document.querySelectorAll("[data-language]").forEach(button => {
  button.onclick = () => runSelected(button.dataset.language);
});

document.addEventListener("click", event => {
  if (!event.target.closest(".fileMenu")) {
    document.querySelectorAll(".fileOptions").forEach(x => {
      x.hidden = true;
    });
  }
});

showPage("dashboard");
refresh().catch(e => notify(e.message));
