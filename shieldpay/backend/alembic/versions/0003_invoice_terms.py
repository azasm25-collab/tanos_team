"""Persist fiat terms and cancellation without changing existing amounts."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("invoices", sa.Column("fiat_quote", sa.Text(), nullable=True))
    op.add_column("invoices", sa.Column("cancelled", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column("invoices", "cancelled")
    op.drop_column("invoices", "fiat_quote")
