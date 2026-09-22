from backend.miniapp_run import tunnel_ready


def test_allocated_url_does_not_mean_connected():
    output = 'Your quick Tunnel has been created! https://example.trycloudflare.com\n'
    assert not tunnel_ready(output)
    assert not tunnel_ready(output + 'initial tunnel connection failed: context deadline exceeded')
    assert tunnel_ready(output + 'INF Registered tunnel connection connIndex=0 protocol=http2')
