"""Add the protected character class, retaining the independent word class."""
from alembic import op

revision = 'd6f91c43a78e'
down_revision = 'b3d62fa0918c'
branch_labels = None
depends_on = None


def _constraint(allow_char):
    keys = "(system_key = 'insignificant' AND kind = 'word')"
    if allow_char:
        keys += " OR (system_key = 'insignificant_char' AND kind = 'char')"
    op.drop_constraint('ck_class_catalog_system', 'class_catalog', type_='check', schema='collations')
    op.create_check_constraint('ck_class_catalog_system', 'class_catalog',
                               f"system_key IS NULL OR (owner_user_id IS NULL AND ({keys}))",
                               schema='collations')


def upgrade():
    _constraint(True)
    # Reuse the global row after a downgrade so that existing assignments survive.
    op.execute("""
        INSERT INTO collations.class_catalog (code, display_name, color_hex, kind, system_key)
        SELECT 'system:insignificant_char', 'Несущественные изменения', '#64748b', 'char', 'insignificant_char'
        WHERE NOT EXISTS (SELECT 1 FROM collations.class_catalog
            WHERE owner_user_id IS NULL AND kind = 'char' AND code = 'system:insignificant_char')
    """)
    op.execute("""
        UPDATE collations.class_catalog SET system_key = 'insignificant_char'
        WHERE id = (SELECT min(id) FROM collations.class_catalog
            WHERE owner_user_id IS NULL AND kind = 'char' AND code = 'system:insignificant_char')
    """)


def downgrade():
    op.execute("UPDATE collations.class_catalog SET system_key = NULL WHERE system_key = 'insignificant_char'")
    _constraint(False)
