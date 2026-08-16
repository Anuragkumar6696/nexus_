# nexus
## Tech Stack

### Backend
- Node.js — Backend runtime
- Express.js — REST API framework
- SQLite — Local persistent database
- JavaScript / TypeScript — Backend development
- REST API — Frontend-backend communication

### Reliability & Control
- Durable work persistence
- Work state machine
- Idempotency / deduplication
- Retry mechanism with exponential backoff
- Bounded retry limits
- Worker health monitoring
- Worker failure and recovery simulation
- Worker quarantine
- Backlog management and controlled recovery
- Release management and rollback
- Failure injection
- Incident detection
- Audit/event logging
- Cache freshness and data disagreement detection

### Database
- SQLite
- Persistent work state
- Worker state
- Retry attempts
- Idempotency records
- Release state
- Audit events
- Cache entries
- Failure injection state

### Development
- npm
- Environment-based configuration
- Modular service/repository architecture
- Local/offline execution

## Tech Stack

### Frontend
- React / Next.js — UI development
- JavaScript / TypeScript — Frontend development
- Tailwind CSS — Styling and responsive UI
- REST API — Backend communication

### Operator Console
- Incident dashboard
- Work monitoring
- Worker monitoring
- Release management
- Rollback controls
- Audit timeline
- Failure injection controls
- Recovery monitoring
- Health and metrics visualization

### Integration
- REST APIs
- Backend-driven state
- API loading and error handling
- Empty and degraded states
- Real-time/polling state updates where implemented

### Development
- npm
- Git / GitHub
- Local development environment
- Offline-first architecture
