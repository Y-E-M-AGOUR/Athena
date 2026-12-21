from app.flask_app import celery
from lib.metastore import get_metastore_loader
from logic.schedule import with_task_logging


@celery.task(bind=True)
@with_task_logging()
def refresh_schema_graph(self, metastore_id, *args, **kwargs):
    """Re-read one metastore's keys and relationships without a full sync."""
    get_metastore_loader(metastore_id).load_schema_graph()
