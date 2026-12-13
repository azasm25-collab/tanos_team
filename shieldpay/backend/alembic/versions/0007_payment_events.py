"""Persist payment status transitions and notification reads."""
from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "invoice_events",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("invoice_id", sa.String(32), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created", sa.BigInteger(), nullable=False),
    )
    op.create_index("ix_invoice_events_invoice_created", "invoice_events", ["invoice_id", "created"])
    op.create_table(
        "notification_reads",
        sa.Column("owner", sa.String(32), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("event_id", sa.String(64), primary_key=True),
    )


def downgrade():
    op.drop_table("notification_reads")
    op.drop_table("invoice_events")
