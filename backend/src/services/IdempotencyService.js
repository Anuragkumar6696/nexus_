const WorkRepo = require('../repositories/WorkRepo');
const ProcessedWorkRepo = require('../repositories/ProcessedWorkRepo');
const AuditLog = require('../events/AuditLog');

class IdempotencyService {
  constructor() {
    this.workRepo = new WorkRepo();
    this.processedRepo = new ProcessedWorkRepo();
  }
  checkWork(workId) {
    const work = this.workRepo.getById(workId);
    const processed = this.processedRepo.getByWorkId(workId);
    return {
      exists: !!work,
      status: work?.status || null,
      processed: !!processed,
      cached_result: processed ? JSON.parse(processed.result_json) : null,
      outcome_hash: processed?.outcome_hash || null,
    };
  }
  recordProcessed(workId, workerId, outcomeHash, result) {
    return this.processedRepo.insert({ work_id: workId, worker_id: workerId, outcome_hash: outcomeHash, result_json: result });
  }
  createDuplicate(workId, count = 2) {
    const src = this.workRepo.getById(workId);
    if (!src) throw new Error('source work not found');
    const results = [];
    const WorkService = require('./WorkService');
    const svc = new WorkService();
    for (let i = 0; i < count; i++) {
      const { work, duplicated } = svc.acceptWork({
        idempotency_key: src.idempotency_key, type: src.type, payload: JSON.parse(src.payload),
      });
      results.push({ work, duplicated });
    }
    AuditLog.record({
      event_type: AuditLog.TYPES.FAILURE_INJECTED, entity_type: 'INJECTION', entity_id: `duplicate-${workId}`,
      severity: AuditLog.SEVERITY.WARN,
      reason: 'Operator injected duplicate work',
      details: { source_work_id: workId, count, idempotency_key: src.idempotency_key },
    });
    return results;
  }
}

module.exports = IdempotencyService;
