"""Keep comparison-local rules and distinguish explicit global rules from old ones."""
from alembic import op
import sqlalchemy as sa

revision = 'a93cf17b6e12'
down_revision = 'd6f91c43a78e'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('preset_rules', sa.Column('context_mode', sa.String(10), nullable=False,
                                           server_default='legacy'), schema='collations')
    op.add_column('comparisons', sa.Column('preset_draft', sa.JSON(), nullable=True), schema='collations')
    # Capture the rules that existing comparisons were using before the first edit.
    op.execute("""
        UPDATE collations.comparisons c
        SET preset_draft = json_build_object('rules', r.rules, 'original', r.rules)
        FROM (
            SELECT p.id, COALESCE(json_agg(json_build_object(
                'kind', t.kind, 'op_type', t.op_type, 'from_str', t.from_str, 'to_str', t.to_str,
                'base_word', t.base_word, 'other_word', t.other_word, 'class_id', t.class_id,
                'context_mode', t.context_mode, 'is_deleted', false
            ) ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS rules
            FROM collations.presets p LEFT JOIN collations.preset_rules t
            ON p.id = t.preset_id AND NOT t.is_deleted GROUP BY p.id
        ) r WHERE c.selected_preset_id = r.id
    """)


def downgrade():
    op.drop_column('comparisons', 'preset_draft', schema='collations')
    op.drop_column('preset_rules', 'context_mode', schema='collations')
