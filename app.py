
import os
import re
import sqlite3
import requests
from pathlib import Path
from flask import Flask, render_template, request, jsonify

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024

DB = os.environ.get("DATABASE_PATH", "coda_x.db")
ONLINECOMPILER_URL = "https://api.onlinecompiler.io/api/run-code-sync/"
MAX_CODE = 100000
MAX_HELPER_FILES = 20
MAX_HELPER_SIZE = 1000000

COMPILERS = {
    "python": ("python-3.14", ".py"),
    "javascript": ("nodejs-24", ".js")
}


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

    explanations = [
        (r"IndentationError:.*expected an indented block",
         "This line needs spaces at the beginning because it belongs inside a function, loop or condition."),

        (r"IndentationError:.*unexpected indent",
         "This line has extra spaces at the beginning. Check its indentation."),

        (r"IndentationError",
         "The spaces at the beginning of this line do not match the required code structure."),

        (r"SyntaxError",
         "There is a syntax mistake. Check brackets, quotes, spelling and punctuation."),

        (r"NameError: name '([^']+)' is not defined",
         "The name is being used before it has been defined. Check its spelling."),

        (r"ModuleNotFoundError: No module named '([^']+)'",
         "A required Python module is not available in this runner."),

        (r"ZeroDivisionError",
         "The program is trying to divide a number by zero."),

        (r"IndexError",
         "The program is trying to access a list position that does not exist."),

        (r"KeyError",
         "The requested dictionary key does not exist."),

        (r"TypeError",
         "The program is using a value in an invalid way. Check its type."),

        (r"ReferenceError",
         "JavaScript is trying to use a variable that is not available."),

        (r"RangeError",
         "JavaScript encountered a value outside the allowed range.")
    ]

    for pattern, explanation in explanations:
        if re.search(pattern, message, re.I):
            line = re.search(r"line (\d+)", message, re.I)
            if line:
                explanation += f" Check line {line.group(1)}."
            return explanation + "\n\nTechnical detail:\n" + message[:1500]

    return (
        "CODA X found a problem. Check the technical detail below "
        "for the error and line number.\n\n" + message[:1500]
    )


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/data")
def get_data():
    with connect() as db:
        folders = [
            dict(x) for x in db.execute(
                "SELECT * FROM folders ORDER BY id"
            )
        ]

        files = [
            dict(x) for x in db.execute(
                "SELECT * FROM files ORDER BY id"
            )
        ]

    return jsonify(folders=folders, files=files)


@app.route("/api/folder", methods=["POST"])
def create_folder():
    data = request.get_json(silent=True) or {}

    try:
        name = clean_name(data.get("name"))

        with connect() as db:
            db.execute(
                "INSERT INTO folders(name) VALUES(?)",
                (name,)
            )

        return jsonify(success=True)

    except ValueError as e:
        return error_json(str(e))

    except sqlite3.IntegrityError:
        return error_json("A folder with that name already exists.")


@app.route("/api/folder/<int:folder_id>", methods=["DELETE"])
def remove_folder(folder_id):
    with connect() as db:
        db.execute(
            "DELETE FROM folders WHERE id=?",
            (folder_id,)
        )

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
                    "SELECT id FROM folders WHERE id=?",
                    (folder_id,)
                ).fetchone()

                if not exists:
                    return error_json(
                        "That folder could not be found.",
                        404
                    )

            cur = db.execute(
                "INSERT INTO files(name,code,folder_id) VALUES(?,?,?)",
                (name, code, folder_id)
            )

            return jsonify(
                success=True,
                id=cur.lastrowid
            )

    except ValueError as e:
        return error_json(str(e))


@app.route("/api/file/<int:file_id>", methods=["GET", "PUT", "DELETE"])
def manage_file(file_id):
    with connect() as db:
        item = db.execute(
            "SELECT * FROM files WHERE id=?",
            (file_id,)
        ).fetchone()

        if not item:
            return error_json("File not found.", 404)

        if request.method == "GET":
            return jsonify(dict(item))

        if request.method == "PUT":
            data = request.get_json(silent=True) or {}

            try:
                name = clean_name(
                    data.get("name", item["name"])
                )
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

        db.execute(
            "DELETE FROM files WHERE id=?",
            (file_id,)
        )

        return jsonify(success=True)


@app.route("/api/run", methods=["POST"])
def run_code():
    api_key = os.environ.get("ONLINECOMPILER_API_KEY", "").strip()

    if not api_key:
        return error_json(
            "The OnlineCompiler API key has not been configured.",
            503
        )

    data = request.get_json(silent=True) or {}

    language = data.get("language")
    file_id = data.get("file_id")
    folder_id = data.get("folder_id")

    if language not in COMPILERS:
        return error_json("Choose Python or JavaScript.")

    compiler, extension = COMPILERS[language]

    with connect() as db:
        if file_id:
            rows = db.execute(
                "SELECT * FROM files WHERE id=?",
                (file_id,)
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

    rows = [
        x for x in rows
        if Path(x["name"]).suffix.lower() == extension
    ]

    if not rows:
        return error_json(
            "No files for the selected language were found."
        )

    main_id = data.get("main_file_id")

    try:
        main_id = int(main_id) if main_id is not None else None
    except (ValueError, TypeError):
        main_id = None

    main = next(
        (x for x in rows if x["id"] == main_id),
        rows[0]
    )

    helpers = [
        x for x in rows
        if x["id"] != main["id"]
    ]

    if len(helpers) > MAX_HELPER_FILES:
        return error_json(
            "This folder has too many helper files. "
            "The runner supports up to 20 helper files per run."
        )

    main_code = main["code"]

    if len(main_code) > MAX_CODE:
        return error_json("The main file is too large.")

    helper_files = []
    total_size = 0

    try:
        for item in helpers:
            name = clean_name(item["name"])
            content = item["code"]

            total_size += len(content.encode("utf-8"))

            if total_size > MAX_HELPER_SIZE:
                return error_json(
                    "The helper files are too large. "
                    "The total limit is 1 MB."
                )

            helper_files.append({
                "name": name,
                "content": content
            })

        response = requests.post(
            ONLINECOMPILER_URL,
            headers={
                "Authorization": api_key,
                "Content-Type": "application/json"
            },
            json={
                "compiler": compiler,
                "code": main_code,
                "files": helper_files,
                "input": "",
                "time_limit": 30
            },
            timeout=45
        )

        if response.status_code == 401:
            return error_json(
                "OnlineCompiler rejected the API key. "
                "Check your Render environment variable.",
                502
            )

        if response.status_code == 429:
            return error_json(
                "The execution limit has been reached. "
                "Please try again later.",
                429
            )

        if not response.ok:
            try:
                detail = response.json().get("error", "")
            except ValueError:
                detail = ""

            return error_json(
                "OnlineCompiler could not run this request. "
                + str(detail)[:500],
                502
            )

        result = response.json()

        output = str(result.get("output") or "")
        stderr = str(result.get("error") or "")
        exit_code = result.get("exit_code")

        success = (
            result.get("status") == "success"
            and exit_code == 0
        )

        return jsonify(
            success=success,
            output=output if success else (
                output + ("\n" if output and stderr else "") + stderr
            )[:12000],
            explanation="" if success else explain_error(
                stderr or output
            ),
            exit_code=exit_code,
            time=result.get("time"),
            memory=result.get("memory")
        )

    except requests.Timeout:
        return error_json(
            "The code runner took too long to respond. Try again.",
            504
        )

    except requests.RequestException:
        return error_json(
            "CODA X could not contact OnlineCompiler. "
            "Check your internet connection and try again.",
            502
        )

    except Exception:
        app.logger.exception("Execution error")
        return error_json(
            "An unexpected execution-service error occurred.",
            500
        )


setup()


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 10000))
    )
