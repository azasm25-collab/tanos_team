"""Store encrypted TOTP configuration and successful login timestamps."""
from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("totp_secret", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("totp_last_step", sa.BigInteger(), nullable=True))
    op.add_column("users", sa.Column("recovery_hashes", sa.Text(), nullable=True))
    op.create_table(
        "login_events",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("owner", sa.String(32), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created", sa.BigInteger(), nullable=False),
    )
    op.create_index("ix_login_events_owner_created", "login_events", ["owner", "created"])


def downgrade():
    op.drop_table("login_events")
    op.drop_column("users", "recovery_hashes")
    op.drop_column("users", "totp_last_step")
    op.drop_column("users", "totp_secret")
