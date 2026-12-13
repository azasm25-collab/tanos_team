from sqlalchemy import select, update

from .analytics import DAY
from .domain import capability
from .models import AuthSession, Invoice, ScheduleRun, Template, User, now


def generate_due(sessions):
    timestamp = now()
    with sessions() as session:
        active_demo = select(AuthSession.id).where(AuthSession.owner == Template.owner, AuthSession.expires > timestamp).exists()
        pending = session.execute(select(Template.id, Template.next_due).join(User, Template.owner == User.id).where(
            Template.automatic.is_(True), Template.next_due <= timestamp,
            (User.role != "demo") | active_demo,
        ).order_by(Template.next_due, Template.id).limit(50)).all()

    for template_id, due in pending:
        with sessions() as session:
            claimed = session.execute(update(Template).where(
                Template.id == template_id, Template.automatic.is_(True), Template.next_due == due,
            ).values(next_due=Template.next_due)).rowcount
            if not claimed:
                continue
            template = session.get(Template, template_id)
            interval = template.interval * DAY
            # Resume the regular cadence after downtime with one catch-up invoice.
            template.next_due = due + ((timestamp - due) // interval + 1) * interval
            invoice = Invoice(owner=template.owner, mode="demo", public_id=capability(), title=template.name,
                              recipient="Customer", amount=template.amount, created=timestamp,
                              expires=timestamp + 3 * DAY)
            session.add(invoice)
            session.flush()
            session.add(ScheduleRun(owner=template.owner, invoice_id=invoice.id, name=template.name, planned=due))
            session.commit()
