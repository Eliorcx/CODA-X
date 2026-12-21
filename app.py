
import os
import sqlite3
from flask import Flask, render_template, request, jsonify

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "coda-x-local-key")
DB = "coda_x.db"

def database():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    return con

def setup():
    with database() as con:
        con.execute("""
        CREATE TABLE IF NOT EXISTS folders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE
        )""")
        con.execute("""
        CREATE TABLE IF NOT EXISTS files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            code TEXT DEFAULT '',
            folder_id INTEGER,
            FOREIGN KEY(folder_id) REFERENCES folders(id)
            ON DELETE CASCADE
        )""")

@app.route("/")
def home():
    return render_template("index.html")

@app.route("/api/data")
def data():
    with database() as con:
        folders = [dict(x) for x in con.execute(
            "SELECT * FROM folders ORDER BY id")]
        files = [dict(x) for x in con.execute(
            "SELECT * FROM files ORDER BY id")]
    return jsonify({"folders": folders, "files": files})

@app.route("/api/folder", methods=["POST"])
def create_folder():
    name = request.json.get("name", "").strip()
    if not name:
        return jsonify(error="Enter a folder name."), 400
    try:
        with database() as con:
            con.execute("INSERT INTO folders(name) VALUES(?)", (name,))
        return jsonify(success=True)
    except sqlite3.IntegrityError:
        return jsonify(error="That folder already exists."), 400

@app.route("/api/file", methods=["POST"])
def create_file():
    data = request.json
    name = data.get("name", "").strip()
    code = data.get("code", "")
    folder_id = data.get("folder_id")
    if not name:
        return jsonify(error="Enter a file name."), 400
    with database() as con:
        if folder_id is not None:
            folder = con.execute(
                "SELECT id FROM folders WHERE id=?", (folder_id,)
            ).fetchone()
            if not folder:
                return jsonify(error="Folder not found."), 404
        cur = con.execute(
            "INSERT INTO files(name,code,folder_id) VALUES(?,?,?)",
            (name, code, folder_id)
        )
        return jsonify(success=True, id=cur.lastrowid)

@app.route("/api/file/<int:file_id>", methods=["GET", "PUT", "DELETE"])
def manage_file(file_id):
    with database() as con:
        file = con.execute(
            "SELECT * FROM files WHERE id=?", (file_id,)
        ).fetchone()
        if not file:
            return jsonify(error="File not found."), 404

        if request.method == "GET":
            return jsonify(dict(file))

        if request.method == "PUT":
            data = request.json
            con.execute(
                "UPDATE files SET name=?, code=? WHERE id=?",
                (data.get("name", file["name"]),
                 data.get("code", ""), file_id)
            )
            return jsonify(success=True)

        con.execute("DELETE FROM files WHERE id=?", (file_id,))
        return jsonify(success=True)

@app.route("/api/folder/<int:folder_id>", methods=["DELETE"])
def delete_folder(folder_id):
    with database() as con:
        con.execute("PRAGMA foreign_keys=ON")
        con.execute("DELETE FROM folders WHERE id=?", (folder_id,))
    return jsonify(success=True)

setup()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 10000)))
