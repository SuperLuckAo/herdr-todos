"""读写：flock 锁、读文档、原子写（临时文件 + os.replace）、mutate 事务。"""

from contextlib import contextmanager
import fcntl
import json
import os
import tempfile

from .errors import TodoError
from .i18n import t
from .schema import now_iso
from .doc import parse_doc, serialize

@contextmanager
def locked(path):
    """Exclusive `flock` on `<path>.lock` for the whole read-modify-write."""
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    handle = os.open(path + ".lock", os.O_RDWR | os.O_CREAT, 0o644)
    try:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield
    finally:
        try:
            fcntl.flock(handle, fcntl.LOCK_UN)
        finally:
            os.close(handle)

@contextmanager
def locked_many(paths):
    """Locks several files' locks in sorted order, so two writers cannot deadlock."""
    handles = []
    try:
        for path in sorted(set(paths)):
            directory = os.path.dirname(path) or "."
            os.makedirs(directory, exist_ok=True)
            handle = os.open(path + ".lock", os.O_RDWR | os.O_CREAT, 0o644)
            fcntl.flock(handle, fcntl.LOCK_EX)
            handles.append(handle)
        yield
    finally:
        for handle in reversed(handles):
            try:
                fcntl.flock(handle, fcntl.LOCK_UN)
            finally:
                os.close(handle)

def read_doc(path):
    """Returns (text, doc). Raises TodoError on missing / unreadable file."""
    if not os.path.isfile(path):
        raise TodoError(
            t("没有待办文件：{path}\n先执行：todo init", path=path),
            2,
        )
    try:
        with open(path, "r", encoding="utf-8") as stream:
            source = stream.read()
    except OSError as error:
        raise TodoError(t("读取失败：{error}", error=error), 2)
    return source, parse_doc(source)

def write_doc(path, doc, keys=None):
    """Validate then atomically replace; never leaves a partial file behind."""
    payload = serialize(doc, keys)
    try:
        json.loads(payload)
    except json.JSONDecodeError as error:  # defensive: must never happen
        raise TodoError(t("待写入内容不是合法 JSON，已放弃：{error}", error=error), 2)
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=directory, prefix=".todos.", suffix=".tmp")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(temp, 0o644)
        os.replace(temp, path)
    except BaseException:
        try:
            os.unlink(temp)
        except OSError:
            pass
        raise
    try:  # make the rename durable
        directory_fd = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    except OSError:
        pass

def mutate(path, change, keys=None):
    """Locked read-modify-write. `change(doc)` returns [(ref, item)].

    `keys` is the serialization key order — pass `ARCHIVE_KEYS` when the file is
    `archive.json`, otherwise archive entries lose their `archived_*` fields.
    """
    stamp = now_iso()
    with locked(path):
        _source, doc = read_doc(path)
        touched = change(doc)
        doc["updated"] = stamp
        write_doc(path, doc, keys)
    return doc, touched
