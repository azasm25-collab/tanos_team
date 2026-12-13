"""Add optional catalog media, inventory and discount codes."""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("stores", sa.Column("logo", sa.Text(), nullable=True))
    op.add_column("products", sa.Column("image", sa.Text(), nullable=True))
    op.add_column("products", sa.Column("stock", sa.Integer(), nullable=True))
    op.create_table(
        "store_promotions",
        sa.Column("store_id", sa.String(32), sa.ForeignKey("stores.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("code", sa.String(32), primary_key=True),
        sa.Column("percent", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "store_order_lines",
        sa.Column("invoice_id", sa.String(32), sa.ForeignKey("invoices.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("product_id", sa.String(32), sa.ForeignKey("products.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("quantity", sa.Integer(), nullable=False),
    )
    op.create_index("ix_store_order_lines_product_id", "store_order_lines", ["product_id"])


def downgrade():
    op.drop_table("store_order_lines")
    op.drop_table("store_promotions")
    op.drop_column("products", "stock")
    op.drop_column("products", "image")
    op.drop_column("stores", "logo")
