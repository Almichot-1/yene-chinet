import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../../core/config.dart';
import '../../../../core/localization/app_localizations.dart';

class ChapaPaymentScreen extends StatefulWidget {
  final String checkoutUrl;
  final String txRef;

  const ChapaPaymentScreen({
    super.key,
    required this.checkoutUrl,
    required this.txRef,
  });

  @override
  State<ChapaPaymentScreen> createState() => _ChapaPaymentScreenState();
}

class _ChapaPaymentScreenState extends State<ChapaPaymentScreen> {
  static const _chapaSecondLevelDomains = ['chapa.co'];

  late final WebViewController _controller;
  late final String _backendHost;
  bool _isLoading = true;
  String? _loadError;

  @override
  void initState() {
    super.initState();
    _backendHost = Uri.parse(baseUrl).host.toLowerCase();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageStarted: (_) {
            if (mounted) {
              setState(() {
                _isLoading = true;
                _loadError = null;
              });
            }
          },
          onPageFinished: (url) {
            if (mounted) setState(() => _isLoading = false);
            // The initial load does not always pass through
            // onNavigationRequest (and in payment-service mock mode the
            // checkout URL is the callback itself), so check here too.
            _maybeFinish(url);
          },
          onWebResourceError: (error) {
            if (mounted) {
              setState(() {
                _isLoading = false;
                _loadError = 'chapa.loadFailed';
              });
            }
          },
          onNavigationRequest: (request) {
            final url = request.url;
            final uri = Uri.parse(url);

            if (_isCallbackUrl(url)) {
              WidgetsBinding.instance.addPostFrameCallback((_) => _maybeFinish(url));
              return NavigationDecision.prevent;
            }

            if (_isAllowedHost(uri.host)) {
              return NavigationDecision.navigate;
            }
            return NavigationDecision.prevent;
          },
        ),
      )
      ..loadRequest(Uri.parse(widget.checkoutUrl));
  }

  bool _finished = false;

  bool _isCallbackUrl(String url) {
    final uri = Uri.tryParse(url);
    if (uri == null) return false;
    return url.startsWith('yenechinet://') ||
        uri.path.endsWith('/api/v1/payments/callback') ||
        uri.path.endsWith('/payments/callback');
  }

  void _maybeFinish(String url) {
    if (_finished || !_isCallbackUrl(url)) return;
    final txRef = Uri.parse(url).queryParameters['tx_ref'];
    if (txRef == null || txRef != widget.txRef) return;
    _finished = true;
    if (mounted) {
      try {
        Navigator.of(context).pop(txRef);
      } catch (_) {}
    }
  }

  bool _isAllowedHost(String host) {
    host = host.toLowerCase();
    if (host == _backendHost || host.endsWith('.$_backendHost')) return true;
    for (final domain in _chapaSecondLevelDomains) {
      if (host == domain || host.endsWith('.$domain')) return true;
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(context.tr('chapa.title')),
        leading: IconButton(
          icon: const Icon(Icons.close),
          tooltip: MaterialLocalizations.of(context).closeButtonTooltip,
          onPressed: () => Navigator.of(context).pop(null),
        ),
      ),
      body: Stack(
        children: [
          WebViewWidget(controller: _controller),
          if (_isLoading)
            const Center(child: CircularProgressIndicator()),
          if (_loadError != null)
            Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.cloud_off, size: 48, color: Colors.grey),
                    const SizedBox(height: 16),
                    Text(
                      context.tr(_loadError!),
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.grey),
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: () {
                        _controller.loadRequest(Uri.parse(widget.checkoutUrl));
                      },
                      child: Text(context.tr('general.retry')),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
