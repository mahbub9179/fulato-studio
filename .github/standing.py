import faulthandler
import os

if os.environ.get("STAND"):
    _h = open(os.path.join(os.environ["STAND"], f"{os.getpid()}.txt"), "w")
    faulthandler.dump_traceback_later(100, repeat=True, file=_h)
