
const $ = (id) => document.getElementById(id);

let folders = [];
let files = [];
let currentFile = null;
let currentFolder = null;
let runTarget = null;

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.error) {
    throw new Error(data.error || data.message || "Request failed.");
  }

  return data;
}

function notify(message) {
  const toast = $("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 2800);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function showPage(page) {
  ["dashboard", "folderPage", "filePage"].forEach(id => {
    $(id).hidden = id !== page;
  });

  if (page === "dashboard") {
    currentFolder = null;
    currentFile = null;
  }
}

function closeLanguageModal() {
  $("languageModal").hidden = true;
  runTarget = null;

  if ($("mainFileChoice")) {
    $("mainFileChoice").innerHTML = "";
  }
}

function openLanguageModal(type, id) {
  runTarget = { type, id };
  $("languageModal").hidden = false;
}

async function refresh() {
  const data = await api("/api/data");

  folders = data.folders || [];
  files = data.files || [];

  renderNavigation();
  renderDashboardFiles();
}

function renderNavigation() {
  $("folderNav").innerHTML = folders.map(folder => `
    <button class="navItem folderNavItem"
      data-folder="${folder.id}">
      📁 <span>${escapeHTML(folder.name)}</span>
    </button>
  `).join("");

  $("fileNav").innerHTML = files
    .filter(file => !file.folder_id)
    .map(file => `
      <button class="navItem fileNavItem"
        data-file="${file.id}">
        📄 <span>${escapeHTML(file.name)}</span>
      </button>
    `).join("");

  document.querySelectorAll("[data-folder]").forEach(button => {
    button.onclick = () => openFolder(button.dataset.folder);
  });

  document.querySelectorAll("[data-file]").forEach(button => {
    button.onclick = () => openFile(button.dataset.file);
  });
}

function renderDashboardFiles() {
  const rootFiles = files.filter(file => !file.folder_id);

  $("dashboardForm").innerHTML = rootFiles.length
    ? `<div class="fileList">
        ${rootFiles.map(file => `
          <button class="fileCard" data-open-file="${file.id}">
            📄 ${escapeHTML(file.name)}
          </button>
        `).join("")}
      </div>`
    : "";

  document.querySelectorAll("[data-open-file]").forEach(button => {
    button.onclick = () => openFile(button.dataset.openFile);
  });
}

function createFolderForm() {
  $("dashboardForm").innerHTML = `
    <div class="formCard">
      <h3>Create Folder</h3>
      <input id="newFolderName" placeholder="Folder name">
      <div class="formActions">
        <button id="saveFolder">Save</button>
        <button id="cancelFolder">Cancel</button>
      </div>
    </div>
  `;

  $("saveFolder").onclick = saveFolder;
  $("cancelFolder").onclick = renderDashboardFiles;
}

async function saveFolder() {
  const name = $("newFolderName").value.trim();

  if (!name) return notify("Enter a folder name.");

  try {
    await api("/api/folder", {
      method: "POST",
      body: JSON.stringify({ name })
    });

    await refresh();
    notify("Folder created.");
  } catch (error) {
    notify(error.message);
  }
}

function createFileForm(folderId = null) {
  const target = folderId ? $("folderForm") : $("dashboardForm");

  target.innerHTML = `
    <div class="formCard">
      <h3>Create File</h3>
      <input id="newFileName" placeholder="File name">
      <textarea id="newFileCode"
        spellcheck="false"
        placeholder="Write your code here..."></textarea>
      <div class="formActions">
        <button id="saveNewFile">Save</button>
        <button id="cancelNewFile">Cancel</button>
      </div>
    </div>
  `;

  $("saveNewFile").onclick = () => saveNewFile(folderId);

  $("cancelNewFile").onclick = () => {
    target.innerHTML = "";
  };
}

async function saveNewFile(folderId) {
  const name = $("newFileName").value.trim();
  const code = $("newFileCode").value;

  if (!name) return notify("Enter a file name.");

  try {
    await api("/api/file", {
      method: "POST",
      body: JSON.stringify({
        name,
        code,
        folder_id: folderId
      })
    });

    await refresh();

    if (folderId) {
      await openFolder(folderId);
    } else {
      $("dashboardForm").innerHTML = "";
    }

    notify("File saved.");
  } catch (error) {
    notify(error.message);
  }
}

async function openFolder(id) {
  const folder = folders.find(item => String(item.id) === String(id));
  if (!folder) return;

  currentFolder = folder.id;
  currentFile = null;

  $("folderTitle").textContent = folder.name;
  $("folderForm").innerHTML = "";

  const folderFiles = files.filter(file =>
    String(file.folder_id) === String(folder.id)
  );

  $("folderFiles").innerHTML = folderFiles.map(file => `
    <div class="fileCard">
      <button data-edit-file="${file.id}">
        📄 ${escapeHTML(file.name)}
      </button>
      <button data-delete-file="${file.id}">⋮</button>
    </div>
  `).join("");

  $("folderRunArea").innerHTML = `
    <button id="runFolder" class="primaryBtn">Run Folder</button>
  `;

  $("runFolder").onclick = () => {
    if (!folderFiles.length) {
      return notify("This folder has no files.");
    }

    openLanguageModal("folder", folder.id);
  };

  document.querySelectorAll("[data-edit-file]").forEach(button => {
    button.onclick = () => openFile(button.dataset.editFile);
  });

  document.querySelectorAll("[data-delete-file]").forEach(button => {
    button.onclick = () => deleteFile(button.dataset.deleteFile);
  });

  showPage("folderPage");
}

async function openFile(id) {
  try {
    const data = await api(`/api/file/${id}`);
    const file = data.file || data;

    currentFile = file.id;
    currentFolder = file.folder_id || null;

    $("editorName").value = file.name || "";
    $("editorCode").value = file.code || "";
    $("editorLanguage").textContent = "Choose a language when you run";
    $("saveStatus").textContent = "Saved";
    $("runOutput").hidden = true;

    showPage("filePage");
  } catch (error) {
    notify(error.message);
  }
}

async function saveCurrentFile() {
  if (!currentFile) {
    return notify("Save the file first.");
  }

  const name = $("editorName").value.trim();
  const code = $("editorCode").value;

  if (!name) return notify("Enter a file name.");

  try {
    await api(`/api/file/${currentFile}`, {
      method: "PUT",
      body: JSON.stringify({ name, code })
    });

    $("saveStatus").textContent = "Saved";
    await refresh();
    notify("Changes saved.");
  } catch (error) {
    notify(error.message);
  }
}

async function deleteFile(id) {
  if (!confirm("Delete this file?")) return;

  try {
    await api(`/api/file/${id}`, { method: "DELETE" });
    await refresh();

    if (currentFolder) {
      await openFolder(currentFolder);
    }

    notify("File deleted.");
  } catch (error) {
    notify(error.message);
  }
}

async function runSelected(language) {
  if (!runTarget) return;

  const target = { ...runTarget };
  closeLanguageModal();

  try {
    let result;

    if (target.type === "file") {
      await saveCurrentFile();

      result = await api("/api/run", {
        method: "POST",
        body: JSON.stringify({
          file_id: target.id,
          language
        })
      });

      displayOutput(result);
    } else {
      const folderFiles = files.filter(file =>
        String(file.folder_id) === String(target.id)
      );

      result = await api("/api/run", {
        method: "POST",
        body: JSON.stringify({
          folder_id: target.id,
          language,
          files: folderFiles
        })
      });

      displayOutput(result);
    }
  } catch (error) {
    notify(error.message);
  }
}

function displayOutput(result) {
  const output = $("runOutput");
  output.hidden = false;

  const text = result.output || result.error || result.message ||
    "Execution finished without output.";

  output.textContent = text;

  if (result.exit_code !== undefined && result.exit_code !== 0) {
    output.textContent += `\n\nExit code: ${result.exit_code}`;
  }
}

$("menuBtn").onclick = () => {
  $("sidebar").classList.toggle("open");
  $("shade").classList.toggle("show");
};

$("shade").onclick = () => {
  $("sidebar").classList.remove("open");
  $("shade").classList.remove("show");
};

$("dashboardNav").onclick = () => showPage("dashboard");
$("createFolderBtn").onclick = createFolderForm;
$("createFileBtn").onclick = () => createFileForm();
$("addFileBtn").onclick = () => createFileForm(currentFolder);
$("backDashboard").onclick = () => showPage("dashboard");
$("backFromFile").onclick = () => {
  if (currentFolder) {
    openFolder(currentFolder);
  } else {
    showPage("dashboard");
  }
};

$("saveBtn").onclick = saveCurrentFile;

$("runBtn").onclick = () => {
  if (!currentFile) return notify("Save the file first.");
  openLanguageModal("file", currentFile);
};

$("closeLanguage").onclick = closeLanguageModal;
$("cancelLanguage").onclick = closeLanguageModal;

$("languageModal").addEventListener("click", event => {
  if (event.target === $("languageModal")) {
    closeLanguageModal();
  }
});

document.querySelectorAll("[data-language]").forEach(button => {
  button.onclick = () => runSelected(button.dataset.language);
});

// Always start on Dashboard with the language selector closed.
$("languageModal").hidden = true;
showPage("dashboard");

refresh().catch(error => notify(error.message));
