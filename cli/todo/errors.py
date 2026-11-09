"""错误类型：CLI 里所有可预期的失败都用它抛出（退出码由 main 决定）。"""

class TodoError(Exception):
    """Fatal, user-facing error. `code` is the process exit code."""

    def __init__(self, message, code=1):
        super().__init__(message)
        self.code = code
