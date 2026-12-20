import logging

from .api import create_app

logging.basicConfig(level=logging.INFO, format="%(message)s")
app = create_app()

if __name__ == "__main__":
    import os
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8000")))
