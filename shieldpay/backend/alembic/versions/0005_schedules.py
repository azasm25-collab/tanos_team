"""Add opt-in automatic Demo invoice schedules."""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("invoice_templates", sa.Column("automatic", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_index("ix_templates_schedule", "invoice_templates", ["automatic", "next_due"])
    op.create_table(
        "schedule_runs",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("owner", sa.String(32), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("invoice_id", sa.String(32), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("planned", sa.BigInteger(), nullable=False),
        sa.Column("created", sa.BigInteger(), nullable=False),
    )
    op.create_index("ix_schedule_runs_owner", "schedule_runs", ["owner", "created"])


def downgrade():
    op.drop_table("schedule_runs")
    op.drop_index("ix_templates_schedule", table_name="invoice_templates")
    op.drop_column("invoice_templates", "automatic")
