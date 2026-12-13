"""Allow published storefronts to use a Testnet receiving address pool."""
from alembic import op
import sqlalchemy as sa

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("stores", sa.Column("checkout_mode", sa.String(7), nullable=False, server_default="demo"))


def downgrade():
    op.drop_column("stores", "checkout_mode")
