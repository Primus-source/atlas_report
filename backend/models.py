from sqlalchemy import create_engine, Column, Integer, String, DateTime, Boolean, JSON, Float, Text
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from datetime import datetime
import os

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:////app/data/atlas.db")
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine)
Base = declarative_base()

class LogEvent(Base):
    __tablename__ = "log_events"
    id = Column(Integer, primary_key=True)
    source = Column(String(50))
    hostname = Column(String(255))
    timestamp = Column(DateTime, index=True)
    event_id = Column(String(50))
    level = Column(String(20))
    message = Column(String(2000))
    raw_data = Column(JSON)
    normalized = Column(JSON)
    hash = Column(String(64), unique=True)
    created_at = Column(DateTime, default=datetime.utcnow)

class Alert(Base):
    __tablename__ = "alerts"
    id = Column(Integer, primary_key=True)
    rule_name = Column(String(255))
    severity = Column(String(20))
    description = Column(String(1000))
    mitre_technique = Column(String(50))
    event_ids = Column(JSON)
    timestamp = Column(DateTime, default=datetime.utcnow)
    resolved = Column(Boolean, default=False)

class TimelineEntry(Base):
    __tablename__ = "timeline_entries"
    id = Column(Integer, primary_key=True)
    case_id = Column(Integer, index=True)
    timestamp = Column(DateTime, index=True)
    event_type = Column(String(50))
    source_host = Column(String(255))
    target_host = Column(String(255), nullable=True)
    details = Column(JSON)
    confidence = Column(Float, default=1.0)
    is_gap = Column(Boolean, default=False)

class Case(Base):
    __tablename__ = "cases"
    id = Column(Integer, primary_key=True)
    name = Column(String(255))
    description = Column(String(1000))
    created_at = Column(DateTime, default=datetime.utcnow)
    status = Column(String(20), default="open")
    timeline_reconstructed = Column(Boolean, default=False)

class Agent(Base):
    __tablename__ = "agents"
    id = Column(Integer, primary_key=True)
    agent_id = Column(String(64), unique=True, index=True)
    hostname = Column(String(255))
    ip_address = Column(String(45))
    os_info = Column(String(500))
    username = Column(String(255))
    is_admin = Column(Boolean, default=False)
    agent_version = Column(String(50))
    first_seen = Column(DateTime, default=datetime.utcnow)
    last_seen = Column(DateTime, default=datetime.utcnow)
    status = Column(String(20), default="online")
    tags = Column(JSON, default=list)

class Task(Base):
    __tablename__ = "tasks"
    id = Column(Integer, primary_key=True)
    task_id = Column(String(64), unique=True)
    agent_id = Column(String(64), index=True)
    task_type = Column(String(50))
    command = Column(Text)
    status = Column(String(20), default="pending")
    created_at = Column(DateTime, default=datetime.utcnow)
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    result = Column(JSON, nullable=True)
    error = Column(Text, nullable=True)
    created_by = Column(String(255), default="analyst")

Base.metadata.create_all(bind=engine)