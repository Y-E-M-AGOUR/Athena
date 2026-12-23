from app.flask_app import celery
from logic import quality as logic
from logic.schedule import with_task_logging


@celery.task(bind=True)
@with_task_logging()
def run_quality_checks(self, *args, **kwargs):
    """Run every data quality check, in every environment."""
    return logic.run_all_checks()
