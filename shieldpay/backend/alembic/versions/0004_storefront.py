"""Add public storefront and catalog metadata."""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("stores", sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("stores", sa.Column("description", sa.String(500), nullable=False, server_default=""))
    op.add_column("products", sa.Column("category", sa.String(100), nullable=False, server_default=""))
    op.add_column("invoices", sa.Column("order_items", sa.Text(), nullable=True))
    op.add_column("invoices", sa.Column("pos", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_index("ix_invoice_store_id", "invoices", ["store_id"])


def downgrade():
    op.drop_index("ix_invoice_store_id", table_name="invoices")
    op.drop_column("invoices", "order_items")
    op.drop_column("invoices", "pos")
    op.drop_column("products", "category")
    op.drop_column("stores", "description")
    op.drop_column("stores", "published")
