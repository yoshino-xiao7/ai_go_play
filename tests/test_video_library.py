import pytest
from conftest import project
from test_generation import generation
from test_video import video_service, h3_catalog, request
from manju.store import DomainError


def test_unified_catalog_keeps_image_clients_compatible(client,video_service):
    images=client.get('/api/workflows').json()['items']
    assert all(item['mode']!='video' for item in images)
    all_items=client.get('/api/workflows?include_video=true').json()['items']
    video_items={item['id']:item for item in all_items if item['mode']=='video'}
    assert set(video_items)=={'builtin-h3-local','builtin-video-interpolate-local','builtin-video-upscale-local','builtin-video-watermark-local'}
    assert len(all_items)==len(images)+len(video_items)
    video=video_items['builtin-h3-local']
    assert video['id']=='builtin-h3-local' and video['ready']
    assert {item['id'] for item in client.get('/api/workflows?include_video=true&mode=video').json()['items']}==set(video_items)


def test_defaults_reach_actual_graph_and_repeated_request_is_stable(client,video_service):
    service,peer=video_service
    p=project(client)
    profile=client.get('/api/video/settings').json()
    defaults={**profile['defaults'],'steps':7,'cfg':3,'duration':6,'audio':False}
    saved=client.put('/api/video/settings',json={**profile,'defaults':defaults})
    assert saved.status_code==200,saved.text
    payload=request(p['id'],parameters={'width':256,'height':256,'seed':12},request_id='defaults-test')
    job=client.post('/api/generations',json=payload)
    assert job.status_code==202,job.text
    assert job.json()['request']['parameters']['steps']==7
    assert job.json()['request']['duration']==6 and not job.json()['request']['audio']
    changed=client.put('/api/video/settings',json={**saved.json(),'defaults':{**defaults,'steps':9}})
    assert changed.status_code==200
    again=client.post('/api/generations',json=payload)
    assert again.status_code==202 and again.json()['id']==job.json()['id']
    # Explicit built-in defaults must not collide with omitted settings that
    # resolved to different saved values at the time of the first request.
    for change in ({"duration": 4}, {"audio": True}, {"parameters": {**payload["parameters"], "steps": 20}}):
        conflict = client.post("/api/generations", json={**payload, **change})
        assert conflict.status_code == 409 and conflict.json()["detail"]["code"] == "idempotency_conflict"
    service.tick()
    result=service.get(job.json()['id'])
    assert result['mapped_graph']['sample']['inputs']['steps']==7
    assert 'audio' not in result['mapped_graph']['video']['inputs']
    assert client.put('/api/video/settings',json=saved.json()).status_code==409


def test_legacy_video_request_hash_replays_random_seed_and_checks_saved_duration(client, video_service):
    from manju.store import fingerprint
    service, peer = video_service
    profile = service.video.settings()
    profile["defaults"].update(duration=8, seed=-1)
    service.video.update(profile)
    body = request(project(client)["id"], parameters={}, request_id="legacy-defaults")
    job = service.create(body)
    # Older databases used the normalized request before merging the profile.
    old_hash = fingerprint(service._validate_request(body))
    with service.store.tx() as connection:
        connection.execute("UPDATE generation_jobs SET request_hash=? WHERE id=?", (old_hash, job["id"]))
    replay = service.create(body)
    assert replay["id"] == job["id"] and replay["request"]["parameters"] == job["request"]["parameters"]
    with pytest.raises(DomainError) as error:
        service.create({**body, "duration": 4})
    assert error.value.detail["code"] == "idempotency_conflict"
    assert not peer.submissions


@pytest.mark.parametrize('change',[{'duration':True},{'seed':1.5},{'cfg':21},{'width':257},{'height':2000},{'audio':'yes'},{'unknown':1}])
def test_invalid_defaults_do_not_write(client,video_service,change):
    before=client.get('/api/video/settings').json()
    response=client.put('/api/video/settings',json={**before,'defaults':{**before['defaults'],**change}})
    assert response.status_code==422,response.text
    assert client.get('/api/video/settings').json()['revision']==before['revision']


def test_legacy_model_update_preserves_defaults(client,video_service):
    profile=client.get('/api/video/settings').json()
    profile['defaults']['duration']=8
    saved=client.put('/api/video/settings',json=profile).json()
    response=client.put('/api/video/settings',json={'revision':saved['revision'],'models':saved['models']})
    assert response.json()['defaults']['duration']==8


def test_three_graph_templates_offline_and_no_submission(client,video_service,monkeypatch):
    service,peer=video_service
    for mode in ('text','frames','reference'):
        result=client.get('/api/video/workflow',params={'mode':mode})
        assert result.status_code==200,result.text
        template=result.json();graph=template['api_graph']
        assert graph['save']['class_type']=='SaveVideo'
        assert graph['condition']['class_type']==('MiniMaxH3ReferenceToVideo' if mode=='reference' else 'MiniMaxH3ImageToVideo')
        assert len(template['placeholder_files'])=={'text':0,'frames':2,'reference':3}[mode]
    assert not service.list()
    monkeypatch.setattr(service.workflows,'object_info',lambda:(_ for _ in ()).throw(DomainError(503,'offline','comfy_unavailable')))
    items={item['id']:item for item in client.get('/api/workflows?include_video=true').json()['items']}
    for name in ('builtin-h3-local','builtin-video-interpolate-local','builtin-video-upscale-local'):
        assert not items[name]['ready']
    assert client.get('/api/video/workflow?mode=reference').status_code==200
    assert client.get('/api/video/workflow?mode=unknown').status_code==422


def test_existing_video_settings_upgrade_and_reopen_preserve_values(client,video_service):
    from manju.video import H3Adapter, DEFAULTS
    service,_=video_service
    profile=client.get('/api/video/settings').json()
    saved=client.put('/api/video/settings',json=profile).json()
    with service.store.tx():
        service.store.conn.execute('ALTER TABLE video_settings DROP COLUMN defaults')
    upgraded=H3Adapter(service.store,service.workflows)
    assert upgraded.settings()=={'revision':saved['revision'],'models':saved['models'],'defaults':DEFAULTS}
    updated=upgraded.update({**upgraded.settings(),'defaults':{**DEFAULTS,'duration':9}})
    reopened=H3Adapter(service.store,service.workflows)
    assert reopened.settings()['defaults']['duration']==9
    assert reopened.settings()['revision']==updated['revision']
