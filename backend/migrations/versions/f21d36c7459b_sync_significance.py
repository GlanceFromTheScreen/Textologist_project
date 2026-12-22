"""Persist significance in both directions and retain the old assignments."""
from alembic import op
import sqlalchemy as sa

revision = 'f21d36c7459b'
down_revision = 'a93cf17b6e12'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('comparison_word_ops', sa.Column('significance_backup', sa.JSON(), nullable=True),
                  schema='collations')
    # Capture previous character classes in the same order used by comparison reads.
    op.execute("""
        WITH ids AS (
            SELECT (SELECT id FROM collations.class_catalog WHERE system_key='insignificant') AS wid,
                   (SELECT id FROM collations.class_catalog WHERE system_key='insignificant_char') AS cid
        ), groups AS (
            SELECT c.word_op_id, json_agg(c.class_id ORDER BY c.id) AS old,
                   bool_and(c.class_id IS NOT DISTINCT FROM ids.cid) AS all_hidden
            FROM collations.comparison_char_ops c CROSS JOIN ids GROUP BY c.word_op_id
        )
        UPDATE collations.comparison_word_ops w
        SET significance_backup = CASE WHEN w.class_id = ids.wid
            THEN json_build_object('class_id', NULL, 'chars', g.old)
            ELSE json_build_object('class_id', w.class_id) END,
            class_id = ids.wid
        FROM groups g CROSS JOIN ids
        WHERE w.id = g.word_op_id AND w.op_type='replace' AND (w.class_id=ids.wid OR g.all_hidden)
    """)
    op.execute("""
        UPDATE collations.comparison_char_ops c
        SET class_id = k.id
        FROM collations.comparison_word_ops w, collations.class_catalog k
        WHERE k.system_key='insignificant_char' AND c.word_op_id=w.id
          AND w.significance_backup->'chars' IS NOT NULL AND c.class_id IS DISTINCT FROM k.id
    """)


def downgrade():
    op.execute("""
        WITH ordered AS (
            SELECT c.id, w.significance_backup->'chars' AS ids,
                   (row_number() OVER (PARTITION BY w.id ORDER BY c.id) - 1)::int AS pos
            FROM collations.comparison_char_ops c JOIN collations.comparison_word_ops w ON c.word_op_id=w.id
            WHERE w.significance_backup->'chars' IS NOT NULL
        )
        UPDATE collations.comparison_char_ops c SET class_id = (o.ids->>o.pos)::int
        FROM ordered o WHERE o.id=c.id
    """)
    op.execute("""
        UPDATE collations.comparison_word_ops SET class_id=(significance_backup->>'class_id')::int
        WHERE significance_backup IS NOT NULL AND significance_backup->'chars' IS NULL
    """)
    op.drop_column('comparison_word_ops', 'significance_backup', schema='collations')
