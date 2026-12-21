
const $ = id => document.getElementById(id);
let folders = [], files = [], currentFolder = null, editing = null;

async function api(url, method="GET", body=null){
 const r=await fetch(url,{method,headers:{"Content-Type":"application/json"},body:body?JSON.stringify(body):null});
 const d=await r.json();
 if(!r.ok) throw Error(d.error||"Request failed");
 return d;
}

async function refresh(){
 const d=await api("/api/data");
 folders=d.folders; files=d.files;
 $("folderNav").innerHTML=folders.map(f=>`<button class="sideItem" onclick="openFolder(${f.id})">📁 ${escapeHTML(f.name)}<small>Folder</small></button>`).join("");
 $("fileNav").innerHTML=files.filter(f=>f.folder_id===null).map(f=>`<button class="sideItem" onclick="editFile(${f.id})">📄 ${escapeHTML(f.name)}</button>`).join("");
 if(currentFolder!==null) renderFiles();
}

function escapeHTML(s){
 return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

$("menuBtn").onclick=()=> $("sidebar").classList.toggle("open");

function dashboard(){
 currentFolder=null; editing=null;
 $("dashboard").hidden=false;
 $("workspace").hidden=true;
 $("createArea").innerHTML="";
 $("editorArea").innerHTML="";
 refresh();
}

function showFolderForm(){
 $("createArea").innerHTML=`<div class="panel"><h3>Folder name</h3><input id="folderName" placeholder="Enter folder name"><button onclick="saveFolder()">Save</button><p id="formError"></p></div>`;
}

async function saveFolder(){
 try{
 await api("/api/folder","POST",{name:$("folderName").value});
 $("createArea").innerHTML="";
 await refresh();
 }catch(e){$("formError").textContent=e.message}
}

function showFileForm(){
 editing=null;
 $("editorArea").innerHTML=`<div class="panel"><h3>Create File</h3><input id="fileName" placeholder="Enter file name"><textarea id="code" placeholder="Enter your code (optional)"></textarea><button onclick="saveFile()">Save</button><p id="formError"></p></div>`;
}

async function saveFile(){
 try{
 await api("/api/file","POST",{name:$("fileName").value,code:$("code").value,folder_id:currentFolder});
 $("editorArea").innerHTML="";
 await refresh();
 }catch(e){$("formError").textContent=e.message}
}

async function openFolder(id){
 currentFolder=id; editing=null;
 const f=folders.find(x=>x.id===id);
 $("dashboard").hidden=true;
 $("workspace").hidden=false;
 $("workspaceTitle").textContent=f.name;
 $("addFileBtn").hidden=false;
 $("editorArea").innerHTML="";
 await refresh();
 $("sidebar").classList.remove("open");
}

function renderFiles(){
 const list=files.filter(f=>f.folder_id===currentFolder);
 $("fileList").innerHTML=list.map(f=>`<div class="fileRow fileCard"><button onclick="editFile(${f.id})">📄 ${escapeHTML(f.name)}</button><div class="fileMenu"><button onclick="fileOptions(${f.id})">☰</button></div></div>`).join("");
}

function fileOptions(id){
 const f=files.find(x=>x.id===id);
 $("editorArea").innerHTML=`<div class="panel"><h3>${escapeHTML(f.name)}</h3><button onclick="editFile(${id})">Edit Code</button> <button onclick="deleteFile(${id})">Delete File</button></div>`;
}

async function editFile(id){
 const f=await api("/api/file/"+id);
 editing=id;
 $("dashboard").hidden=true;
 $("workspace").hidden=false;
 $("workspaceTitle").textContent=f.name;
 $("addFileBtn").hidden=true;
 $("editorArea").innerHTML=`<div class="panel"><input id="fileName" value="${escapeHTML(f.name)}"><textarea id="code"></textarea><button onclick="updateFile()">Save</button><button onclick="runFile()">Run</button><p id="output"></p></div>`;
 $("code").value=f.code;
 $("sidebar").classList.remove("open");
}

async function updateFile(){
 try{
 await api("/api/file/"+editing,"PUT",{name:$("fileName").value,code:$("code").value});
 await refresh();
 $("output").textContent="Saved successfully.";
 }catch(e){$("output").textContent=e.message}
}

async function deleteFile(id){
 if(!confirm("Are you sure you want to delete this file?"))return;
 await api("/api/file/"+id,"DELETE");
 $("editorArea").innerHTML="";
 await refresh();
}

async function runFile(){
 await updateFile();
 $("output").textContent="Saved. Execution is not yet enabled.";
}

refresh().catch(e=>alert(e.message));
