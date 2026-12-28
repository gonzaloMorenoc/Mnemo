"""Panel y comandos de relevo. La identidad siempre procede de la sesión."""
from typing import Annotated, Literal
from uuid import UUID

import psycopg
from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator

from src.continuity import drills
from src.security import AuthenticatedUser, get_current_user

router = APIRouter(prefix="/brain")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Start(StrictModel):
    action: Literal["start"]
    task_signature: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


Track = Literal["general", "functional", "technical"]


class Practice(StrictModel):
    action: Literal["practice"]
    track: Track
    domain: str = Field(default="", max_length=300)
    task_signature: str = Field(pattern=r"^[a-f0-9]{64}$")


class Existing(StrictModel):
    drill_id: UUID
    version: int = Field(ge=1, strict=True)


class Revert(Existing):
    action: Literal["discard", "withdraw"]


class DraftAnswer(StrictModel):
    outcome: Literal["independent", "assisted", "blocked"]
    note: str = Field(max_length=800)
    minutes: int = Field(ge=0, le=1440, strict=True)
    interventions: int = Field(ge=0, le=100, strict=True)


class Answer(DraftAnswer):
    note: str = Field(min_length=1, max_length=800)
    minutes: int = Field(ge=1, le=1440, strict=True)

    @model_validator(mode="after")
    def consistent(self):
        if self.outcome == "independent" and self.interventions:
            raise ValueError("Una tarea autónoma no admite intervenciones")
        if self.outcome == "assisted" and not self.interventions:
            raise ValueError("Indica cuántas intervenciones hubo")
        return self


class Record(Existing):
    action: Literal["save", "submit"]
    answers: list[DraftAnswer | None] = Field(min_length=1, max_length=5)

    @model_validator(mode="after")
    def check_submission(self):
        if self.action == "submit":
            for answer in self.answers:
                if answer is not None:
                    Answer.model_validate(answer.model_dump())
        return self


class Review(Existing):
    action: Literal["return", "validate"]
    feedback: str = Field(min_length=1, max_length=800)


class Blocker(StrictModel):
    drill_id: UUID
    task_index: int = Field(ge=0, le=4, strict=True)
    item_id: UUID
    revision: int = Field(ge=1, strict=True)


class Resolve(Blocker):
    action: Literal["resolve"]


class Repeat(Blocker):
    action: Literal["repeat"]


def _execute(fn, **params):
    try:
        return fn(**params)
    except drills.Conflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(403, "Acción no permitida para este usuario o estado") from exc
    except drills.Unavailable as exc:
        raise HTTPException(404, "Proyecto o ensayo no disponible") from exc
    except psycopg.Error as exc:
        raise HTTPException(502, "No se pudo consultar o guardar el ensayo") from exc


@router.get("")
def brain(org_id: UUID, project: str = Query(min_length=1, max_length=300),
          user: AuthenticatedUser = Depends(get_current_user)):
    return _execute(drills.dashboard, org_id=str(org_id), project=project, user_id=user.user_id)


@router.get("/learning")
def learning(org_id: UUID, project: str = Query(min_length=1, max_length=300),
             track: Track = "general", domain: str = Query(default="", max_length=300),
             user: AuthenticatedUser = Depends(get_current_user)):
    return _execute(drills.learning, org_id=str(org_id), project=project, user_id=user.user_id,
                    track=track, domain=domain)


@router.get("/portfolio")
def portfolio(org_id: UUID, user: AuthenticatedUser = Depends(get_current_user)):
    return _execute(drills.portfolio, org_id=str(org_id), user_id=user.user_id)


@router.get("/report")
def report(org_id: UUID, project: str = Query(min_length=1, max_length=300),
           user: AuthenticatedUser = Depends(get_current_user)):
    return _execute(drills.executive_report, org_id=str(org_id), project=project, user_id=user.user_id)


@router.post("/drills")
def record(command: Annotated[Start | Practice | Revert | Record | Review | Resolve | Repeat, Body(discriminator="action")],
           org_id: UUID, project: str = Query(min_length=1, max_length=300),
           user: AuthenticatedUser = Depends(get_current_user)):
    confirmation = _execute(drills.change, org_id=str(org_id), project=project, user_id=user.user_id, command=command)
    return {"ok": True, **(confirmation or {})}


@router.get("/analysis")
def project_analysis(org_id: UUID, project: str = Query(min_length=1, max_length=300),
                     user: AuthenticatedUser = Depends(get_current_user)):
    from src.continuity.analysis import analysis
    return _execute(analysis, org_id=str(org_id), project=project, user_id=user.user_id)
