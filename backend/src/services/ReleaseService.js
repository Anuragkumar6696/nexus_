const { newReleaseId } = require('../utils/ids');
const { nowMs } = require('../utils/time');
const ReleaseRepo = require('../repositories/ReleaseRepo');
const AuditLog = require('../events/AuditLog');

class ReleaseService {
  constructor() {
    this.releaseRepo = new ReleaseRepo();
  }

  bootstrapFirstRelease() {
    const active = this.releaseRepo.getActive();
    if (active) return active;
    const existingV1 = this.releaseRepo.getByVersion('v1');
    if (existingV1) return this.deploy(existingV1.id);
    const id = newReleaseId();
    this.releaseRepo.insert({ id, version: 'v1', reason: 'Bootstrap initial release', config_json: { bootstrap: true } });
    return this.deploy(id);
  }

  create({ version, reason, config_json }) {
    if (!version) throw new Error('version required');
    const existing = this.releaseRepo.getByVersion(version);
    if (existing) throw new Error(`version ${version} already exists`);
    const id = newReleaseId();
    this.releaseRepo.insert({ id, version, reason, config_json });
    const rel = this.releaseRepo.getById(id);
    AuditLog.record({
      event_type: AuditLog.TYPES.RELEASE_CREATED, entity_type: 'RELEASE', entity_id: id,
      severity: AuditLog.SEVERITY.INFO,
      reason: reason || 'Created via API',
      details: { version }, release_id: id,
    });
    return rel;
  }

  deploy(idOrVersion) {
    const rel = this.releaseRepo.getById(idOrVersion) || this.releaseRepo.getByVersion(idOrVersion);
    if (!rel) throw new Error('release not found');
    const previous = this.releaseRepo.getActive();
    if (rel.is_active) return rel;
    const deployed = this.releaseRepo.deploy(rel.id);
    AuditLog.record({
      event_type: AuditLog.TYPES.RELEASE_DEPLOYED, entity_type: 'RELEASE', entity_id: deployed.id,
      severity: AuditLog.SEVERITY.INFO,
      reason: `Release ${deployed.version} deployed (previous: ${previous?.version || 'none'})`,
      details: {
        previous_version: previous?.version || null,
        rollback_target: deployed.rollback_target,
        deployed_at: deployed.deployed_at,
      },
      release_id: deployed.id,
    });
    return deployed;
  }

  rollbackActive(operatorReason = null) {
    const active = this.releaseRepo.getActive();
    if (!active) throw new Error('No active release');
    if (!active.rollback_target) {
      AuditLog.record({
        event_type: AuditLog.TYPES.INVALID_TRANSITION, entity_type: 'RELEASE', entity_id: active.id,
        severity: AuditLog.SEVERITY.ERROR, release_id: active.id,
        reason: 'Rollback attempted but no rollback_target configured',
      });
      throw new Error('No rollback target configured');
    }
    AuditLog.record({
      event_type: AuditLog.TYPES.ROLLBACK_STARTED, entity_type: 'RELEASE', entity_id: active.id,
      severity: AuditLog.SEVERITY.WARN,
      reason: operatorReason || `Operator requested rollback: ${active.version} → ${active.rollback_target}`,
      details: { from: active.version, to: active.rollback_target }, release_id: active.id,
    });
    const res = this.releaseRepo.rollbackActive();
    AuditLog.record({
      event_type: AuditLog.TYPES.ROLLBACK_COMPLETED, entity_type: 'RELEASE', entity_id: res.target.id,
      severity: AuditLog.SEVERITY.INFO,
      reason: `Rollback complete: ${res.from} → ${res.to}`,
      details: res, release_id: res.target.id,
    });
    return res;
  }

  markBad(idOrVersion, reason) {
    const rel = this.releaseRepo.getById(idOrVersion) || this.releaseRepo.getByVersion(idOrVersion);
    if (!rel) throw new Error('release not found');
    this.releaseRepo.markBad(rel.id);
    AuditLog.record({
      event_type: AuditLog.TYPES.RELEASE_FAILED, entity_type: 'RELEASE', entity_id: rel.id,
      severity: AuditLog.SEVERITY.CRITICAL, release_id: rel.id,
      reason: reason || 'Operator/System marked release as BAD',
    });
    return this.releaseRepo.getById(rel.id);
  }

  get(idOrVersion) {
    return this.releaseRepo.getById(idOrVersion) || this.releaseRepo.getByVersion(idOrVersion) || null;
  }

  list() { return this.releaseRepo.list(); }
  active() { return this.releaseRepo.getActive(); }
}

module.exports = ReleaseService;
