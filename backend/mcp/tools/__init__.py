"""Tool packages — importing this registers every namespaced tool.

Adding a new tool: create a module here, define handler(s), and call
``registry.register(ToolDef(...))`` inside it. Then import the module from
this ``__init__`` so the registration runs at import time.
"""

from . import comms  # noqa: F401
from . import crm  # noqa: F401
from . import payments  # noqa: F401
from . import workflow  # noqa: F401
