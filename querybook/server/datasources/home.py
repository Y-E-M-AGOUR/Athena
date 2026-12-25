from app.datasource import api_assert, register
from datasources.dictionary import in_environment
from logic import ask as ask_logic
from logic import home as logic

MAX_QUESTION = 500


@register("/home/", methods=["GET"])
@in_environment
def get_home_summary(environment_id):
    return logic.get_summary(environment_id)


@register("/ask/", methods=["GET"])
@in_environment
def get_ask_context(environment_id, question):
    api_assert(
        isinstance(question, str) and 0 < len(question.strip()) <= MAX_QUESTION,
        f"Type a question of up to {MAX_QUESTION} characters",
    )
    return ask_logic.get_context(environment_id, question.strip())
