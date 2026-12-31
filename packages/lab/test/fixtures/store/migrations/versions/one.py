from alembic import op

revision, down_revision = "one", None


def upgrade():
    op.execute("CREATE TABLE orders (state TEXT)")
