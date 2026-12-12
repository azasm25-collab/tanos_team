from alembic import context

from shieldpay.config import Settings, database
from shieldpay.models import Base

settings = Settings.load()
if context.is_offline_mode():
    context.configure(url=settings.database, target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    with database(settings).kw["bind"].connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata)
        with context.begin_transaction():
            context.run_migrations()
