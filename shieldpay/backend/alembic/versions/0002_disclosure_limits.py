"""Add optional limits to shared reports."""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("disclosures", sa.Column("max_views", sa.Integer(), nullable=True))


def downgrade():
    op.drop_column("disclosures", "max_views")
