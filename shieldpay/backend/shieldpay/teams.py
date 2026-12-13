from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field
from sqlalchemy import select, update

from .authentication import db, member, viewer
from .domain import AccountEmail, Input, capability, digest
from .models import TeamInvite, TeamMember, User, now

router = APIRouter(prefix="/api/team", tags=["Team"])
WORKSPACE_COOKIE = "shieldpay_workspace"
TeamRole = Literal["admin", "cashier", "accountant"]


class RoleInput(Input):
    role: TeamRole


class InviteInput(AccountEmail, RoleInput):
    pass


class AcceptInput(Input):
    token: str = Field(pattern=r"^[a-zA-Z0-9_-]{43}$")


class WorkspaceInput(Input):
    id: str = Field(pattern=r"^[a-f0-9]{32}$")


def active_workspace(request, actor, session, *, fallback=False):
    selected = request.cookies.get(WORKSPACE_COOKIE)
    expected = request.headers.get("X-ShieldPay-Workspace")
    if not selected or selected == actor.id:
        owner, role = actor, "owner"
    else:
        membership = session.get(TeamMember, (selected, actor.id), populate_existing=True)
        if membership:
            owner, role = session.get(User, membership.owner), membership.role
        elif fallback:
            owner, role = actor, "owner"
        else:
            raise HTTPException(403, "Workspace access was revoked. Reload to return to your workspace.")
    if expected and expected != owner.id and not fallback:
        raise HTTPException(409, "Workspace changed. Reload before continuing.")
    return owner, role


def workspace_access(*roles):
    def access(request: Request, actor=Depends(viewer), session=Depends(db)):
        owner, role = active_workspace(request, actor, session)
        if role != "owner" and role not in roles:
            raise HTTPException(403, "Your workspace role does not allow this action.")
        request.state.workspace_role = role
        return owner
    return access


owner_only = workspace_access()
operations = workspace_access("admin")
accounting = workspace_access("admin", "accountant")
point_of_sale = workspace_access("admin", "cashier")
workspace_read = workspace_access("admin", "cashier", "accountant")


def describe(owner, role):
    return {"id": owner.id, "name": owner.email, "role": role}


def lock_workspace(session, owner):
    session.execute(update(User).where(User.id == owner).values(created=User.created))


def require_team_manager(request, actor, session):
    owner, role = active_workspace(request, actor, session)
    lock_workspace(session, owner.id)
    owner, role = active_workspace(request, actor, session)
    if role not in {"owner", "admin"}:
        raise HTTPException(403, "Your workspace role does not allow this action.")
    return owner, role


def check_assignment(manager, target):
    if manager != "owner" and target == "admin":
        raise HTTPException(403, "Only the owner can manage administrators.")


@router.get("/workspaces")
def workspaces(request: Request, actor=Depends(member), session=Depends(db)):
    current = active_workspace(request, actor, session, fallback=True)
    return {"active": describe(*current), "items": [describe(actor, "owner"), *[
        describe(owner, membership.role) for owner, membership in session.execute(
            select(User, TeamMember).join(TeamMember, TeamMember.owner == User.id)
            .where(TeamMember.user_id == actor.id).order_by(User.email)
        )
    ]]}


@router.put("/workspace", status_code=204)
def select_workspace(data: WorkspaceInput, response: Response, request: Request,
                     actor=Depends(member), session=Depends(db)):
    if data.id != actor.id and not session.get(TeamMember, (data.id, actor.id)):
        raise HTTPException(404, "Workspace not found.")
    response.set_cookie(WORKSPACE_COOKIE, data.id, httponly=True, samesite="strict",
                        secure=request.app.state.settings.secure_cookie)


@router.get("/members")
def members(request: Request, actor=Depends(member), session=Depends(db)):
    owner, _ = require_team_manager(request, actor, session)
    return {"members": [{"id": owner.id, "email": owner.email, "role": "owner"}, *[
        {"id": user.id, "email": user.email, "role": membership.role}
        for user, membership in session.execute(select(User, TeamMember)
            .join(TeamMember, TeamMember.user_id == User.id).where(TeamMember.owner == owner.id).order_by(User.email))
    ]], "invites": [{"email": invite.email, "role": invite.role, "expires": invite.expires}
                    for invite in session.scalars(select(TeamInvite).where(
                        TeamInvite.owner == owner.id, TeamInvite.expires > now()))]}


@router.post("/invites", status_code=201)
def invite(data: InviteInput, request: Request, actor=Depends(member), session=Depends(db)):
    owner, role = require_team_manager(request, actor, session)
    check_assignment(role, data.role)
    if data.email == owner.email or session.scalar(select(TeamMember.user_id)
            .join(User, User.id == TeamMember.user_id).where(TeamMember.owner == owner.id, User.email == data.email)):
        raise HTTPException(409, "This account already belongs to the workspace.")
    previous = session.get(TeamInvite, (owner.id, data.email))
    token = capability()
    if previous:
        check_assignment(role, previous.role)
    session.merge(TeamInvite(owner=owner.id, email=data.email, role=data.role,
                             token_hash=digest(token), expires=now() + 86400))
    session.commit()
    return {"token": token}


@router.post("/accept", status_code=204)
def accept(data: AcceptInput, actor=Depends(member), session=Depends(db)):
    token_hash = digest(data.token)
    owner = session.scalar(select(TeamInvite.owner).where(TeamInvite.token_hash == token_hash, TeamInvite.email == actor.email))
    if not owner:
        raise HTTPException(404, "Invitation is invalid or expired.")
    lock_workspace(session, owner)
    invitation = session.get(TeamInvite, (owner, actor.email))
    if not invitation or invitation.token_hash != token_hash or invitation.expires <= now():
        raise HTTPException(404, "Invitation is invalid or expired.")
    if not session.get(TeamMember, (owner, actor.id)):
        session.add(TeamMember(owner=owner, user_id=actor.id, role=invitation.role))
    session.delete(invitation)
    session.commit()


@router.delete("/invites/{email}", status_code=204)
def revoke_invite(email: str, request: Request, actor=Depends(member), session=Depends(db)):
    owner, role = require_team_manager(request, actor, session)
    invitation = session.get(TeamInvite, (owner.id, email.lower()))
    if not invitation:
        raise HTTPException(404, "Invitation is invalid or expired.")
    check_assignment(role, invitation.role)
    session.delete(invitation)
    session.commit()


def manageable_member(request, actor, session, user_id):
    owner, role = require_team_manager(request, actor, session)
    membership = session.get(TeamMember, (owner.id, user_id))
    if not membership:
        raise HTTPException(404, "Workspace member not found.")
    check_assignment(role, membership.role)
    return membership, role


@router.patch("/members/{user_id}", status_code=204)
def assign(user_id: str, data: RoleInput, request: Request, actor=Depends(member), session=Depends(db)):
    membership, role = manageable_member(request, actor, session, user_id)
    check_assignment(role, data.role)
    membership.role = data.role
    session.commit()


@router.delete("/members/{user_id}", status_code=204)
def remove(user_id: str, request: Request, actor=Depends(member), session=Depends(db)):
    membership, _ = manageable_member(request, actor, session, user_id)
    session.delete(membership)
    session.commit()
