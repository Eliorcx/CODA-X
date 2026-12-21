
import os
import re
import sqlite3
import requests
from pathlib import Path
from flask import Flask, render_template, request, jsonify

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024

DB = os.environ.get("DATABASE_PATH", "coda_x.db")
PISTON_URL = os.environ.get("PISTON_URL", "").rstrip("/")
MAX_CODE = 100000

def connect():
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db

def setup():
    Path(DB).parent.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS folders(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE
        );
        CREATE TABLE IF NOT EXISTS files(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            code TEXT NOT NULL DEFAULT '',
            folder_id INTEGER REFERENCES folders(id) ON DELETE CASCADE
        );
        """)

def clean_name(name):
    name = Path(str(name or "").strip()).name
    if not name or name in (".", "..") or len(name) > 100:
        raise ValueError("Enter a valid name.")
    return name

def error_json(message, status=400):
    return jsonify(success=False, error=message), status

def explain_error(message):
    message = str(message or "").strip()
    if not message:
        return "The program did not produce an error message."

    patterns = [
        (r"SyntaxError:.*invalid syntax", "There is a syntax mistake. Check the punctuation, brackets and spelling on the line mentioned."),
        (r"IndentationError:.*expected an indented block", "This line needs spaces at the beginning because it belongs inside a function, loop or condition."),
        (r"IndentationError:.*unexpected indent", "This line has extra spaces at the beginning. Check that its indentation matches the surrounding code."),
        (r"IndentationError", "The spaces at the beginning of this line do not match the required code structure."),
        (r"NameError: name '([^']+)' is not defined", r"The name '\1' is being used before it has been defined. Check its spelling or create it first."),
        (r"ModuleNotFoundError: No module named '([^']+)'", r"The Python module '\1' is not installed in this runner."),
        (r"TypeError:", "The program is using a value in a way that does not match its type. Check the values passed to this operation."),
        (r"IndexError:", "The code is trying to access a list position that does not exist."),
        (r"KeyError:", "The requested key does not exist in this dictionary."),
        (r"ZeroDivisionError:", "The code is trying to divide a number by zero."),
        (r"ReferenceError:", "JavaScript is trying to use a variable that is not available."),
        (r"TypeError:", "JavaScript is using a value in an invalid way. Check the value and the operation."),
        (r"SyntaxError:", "There is a JavaScript syntax mistake. Check brackets, quotes and punctuation."),
    ]

    for pattern, explanation in patterns:
        if re.search(pattern, message, re.I):
            explanation = re.sub(pattern, explanation, message, flags=re.I)
            return explanation + "\n\nTechnical detail: " + message[:1500]

    return "CODA X found a problem. Read the technical detail below to locate the line and cause.\n\n" + message[:1500]

@app.route("/")
def home():
    return render_template("index.html")

@app.route("/api/data")
def get_data():
    with connect() as db:
        folders = [dict(x) for x in db.execute(
            "SELECT * FROM folders ORDER BY id")]
        files = [dict(x) for x in db.execute(
            "SELECT * FROM files ORDER BY id")]
    return jsonify(folders=folders, files=files)

@app.route("/api/folder", methods=["POST"])
def create_folder():
    try:
        name = clean_name(request.json.get("name"))
        with connect() as db:
            db.execute("INSERT INTO folders(name) VALUES(?)", (name,))
        return jsonify(success=True)
    except ValueError as e:
        return error_json(str(e))
    except sqlite3.IntegrityError:
        return error_json("A folder with that name already exists.")

@app.route("/api/folder/<int:folder_id>", methods=["DELETE"])
def remove_folder(folder_id):
    with connect() as db:
        db.execute("DELETE FROM folders WHERE id=?", (folder_id,))
    return jsonify(success=True)

@app.route("/api/file", methods=["POST"])
def create_file():
    data = request.get_json(silent=True) or {}
    try:
        name = clean_name(data.get("name"))
        code = str(data.get("code", ""))
        folder_id = data.get("folder_id")
        if len(code) > MAX_CODE:
            return error_json("This file is too large.")
        with connect() as db:
            if folder_id is not None:
                exists = db.execute(
                    "SELECT id FROM folders WHERE id=?", (folder_id,)
                ).fetchone()
                if not exists:
                    return error_json("That folder could not be found.", 404)
            cur = db.execute(
                "INSERT INTO files(name,code,folder_id) VALUES(?,?,?)",
                (name, code, folder_id)
            )
            return jsonify(success=True, id=cur.lastrowid)
    except ValueError as e:
        return error_json(str(e))

@app.route("/api/file/<int:file_id>", methods=["GET", "PUT", "DELETE"])
def manage_file(file_id):
    with connect() as db:
        item = db.execute(
            "SELECT * FROM files WHERE id=?", (file_id,)
        ).fetchone()

        if not item:
            return error_json("File not found.", 404)

        if request.method == "GET":
            return jsonify(dict(item))

        if request.method == "PUT":
            data = request.get_json(silent=True) or {}
            try:
                name = clean_name(data.get("name", item["name"]))
            except ValueError as e:
                return error_json(str(e))
            code = str(data.get("code", ""))
            if len(code) > MAX_CODE:
                return error_json("This file is too large.")
            db.execute(
                "UPDATE files SET name=?,code=? WHERE id=?",
                (name, code, file_id)
            )
            return jsonify(success=True)

        db.execute("DELETE FROM files WHERE id=?", (file_id,))
        return jsonify(success=True)

@app.route("/api/run", methods=["POST"])
def run_code():
    if not PISTON_URL:
        return error_json(
            "The secure Python and JavaScript execution service has not been connected yet.",
            503
        )

    data = request.get_json(silent=True) or {}
    language = data.get("language")
    file_id = data.get("file_id")
    folder_id = data.get("folder_id")

    if language not in ("python", "javascript"):
        return error_json("Choose Python or JavaScript.")

    with connect() as db:
        if file_id:
            rows = db.execute(
                "SELECT * FROM files WHERE id=?", (file_id,)
            ).fetchall()
        elif folder_id:
            rows = db.execute(
                "SELECT * FROM files WHERE folder_id=? ORDER BY id",
                (folder_id,)
            ).fetchall()
        else:
            return error_json("Choose a file or folder.")

    if not rows:
        return error_json("There are no files to run.")

    extension = ".py" if language == "python" else ".js"
    rows = [x for x in rows if Path(x["name"]).suffix.lower() == extension]

    if not rows:
        return error_json("No files for the selected language were found.")

    main_id = data.get("main_file_id")
    main = next((x for x in rows if x["id"] == main_id), rows[0])
    ordered = [main] + [x for x in rows if x["id"] != main["id"]]

    files = [{
        "name": clean_name(x["name"]),
        "content": x["code"]
    } for x in ordered]

    try:
        runtime_list = requests.get(
            PISTON_URL + "/api/v2/runtimes", timeout=15
        )
        runtime_list.raise_for_status()
        runtimes = runtime_list.json()

        runtime_name = "python" if language == "python" else "javascript"
        runtime = next(
            (x for x in runtimes if x.get("language") == runtime_name),
            None
        )
        if not runtime:
            return error_json("The selected language is not installed in the runner.", 503)

        result = requests.post(
            PISTON_URL + "/api/v2/execute",
            json={
                "language": runtime_name,
                "version": runtime["version"],
                "files": files,
                "stdin": "",
                "compile_timeout": 10000,
                "run_timeout": 3000
            },
            timeout=25
        )
        result.raise_for_status()
        result = result.json()

        run = result.get("run", {})
        output = run.get("output") or run.get("stderr") or run.get("stdout") or ""
        success = run.get("code") == 0 and not run.get("signal")

        return jsonify(
            success=success,
            output=output[:12000],
            explanation="" if success else explain_error(output),
            exit_code=run.get("code")
        )

    except requests.RequestException:
        return error_json(
            "CODA X could not contact the execution service. Check its address and availability.",
            502
        )
    except Exception:
        app.logger.exception("Execution error")
        return error_json("An unexpected execution-service error occurred.", 500)

setup()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 10000)))
