import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/connectivity/connectivity_utils.dart';
import '../../../../core/widgets/retry_snackbar.dart';
import '../../models/booking.dart';
import '../../models/shipment_flow_step.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/branded_header.dart';
import '../widgets/shipment_stepper.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../data/payment_repository.dart';
import 'chapa_payment_screen.dart';

class PaymentServiceScreen extends ConsumerStatefulWidget {
  final Booking booking;

  const PaymentServiceScreen({super.key, required this.booking});

  @override
  ConsumerState<PaymentServiceScreen> createState() =>
      _PaymentServiceScreenState();
}

class _PaymentServiceScreenState extends ConsumerState<PaymentServiceScreen> {
  PaymentMethod _selectedMethod = PaymentMethod.mobileMoney;
  String _selectedMobileProvider = 'Chapa';
  bool _isProcessing = false;

  Future<void> _showMobileMoneyProviderPicker() async {
    final provider = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: Theme.of(context).colorScheme.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) {
        final appColors = context.appColors;
        return SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: 12),
              Text(
                context.tr('payment.mobile.provider'),
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 8),
              ListTile(
                leading: Icon(Icons.phone_android, color: appColors.accent),
                title: const Text('Chapa'),
                trailing: _selectedMobileProvider == 'Chapa'
                    ? Icon(Icons.check, color: appColors.accent)
                    : null,
                onTap: () => Navigator.pop(context, 'Chapa'),
              ),
              const SizedBox(height: 10),
            ],
          ),
        );
      },
    );

    if (provider != null && mounted) {
      setState(() {
        _selectedMethod = PaymentMethod.mobileMoney;
        _selectedMobileProvider = provider;
      });
    }
  }

  Future<void> _handleConfirmPayment() async {
    if (_isProcessing) return;
    if (!isOnlineSync(ref)) {
      if (!mounted) return;
      showRetrySnackBar(
        context,
        message: context.tr('common.offline'),
        onRetry: _handleConfirmPayment,
      );
      return;
    }

    if (_selectedMethod == PaymentMethod.cash) {
      final completedBooking = widget.booking.copyWith(
        paymentMethod: _selectedMethod,
      );
      if (!mounted) return;
      Navigator.pushNamed(
        context,
        '/payment_success',
        arguments: completedBooking,
      );
      return;
    }

    setState(() => _isProcessing = true);

    try {
      final repo = ref.read(paymentRepositoryProvider);
      final token = await ref.read(authProvider.notifier).getValidAccessToken();
      if (token == null || token.isEmpty) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(context.tr('payment.error.authRequired'))),
          );
        }
        return;
      }

      final rawTotal = widget.booking.total.replaceAll(RegExp(r'[^0-9.]'), '');
      final amount = double.tryParse(rawTotal) ?? 0;

      if (amount <= 0) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(context.tr('payment.error.invalidAmount'))),
          );
        }
        return;
      }

      final result = await repo.initPayment(
        accessToken: token,
        freightRequestId: widget.booking.shipmentId,
        amount: amount,
      );

      final checkoutUrl = result['checkoutUrl'] as String?;
      final txRef = result['txRef'] as String?;

      if (checkoutUrl == null || txRef == null) {
        throw Exception('Invalid payment response from server');
      }

      if (!mounted) return;

      final callbackTxRef = await Navigator.push<String>(
        context,
        MaterialPageRoute(
          builder: (_) =>
              ChapaPaymentScreen(checkoutUrl: checkoutUrl, txRef: txRef),
        ),
      );

      if (callbackTxRef == null) {
        setState(() => _isProcessing = false);
        return;
      }

      final verifyResult = await repo.verifyPayment(
        accessToken: token,
        txRef: callbackTxRef,
      );

      final status = verifyResult['status'] as String?;

      if (!mounted) return;

      if (status == 'success' || status == 'paid') {
        final completedBooking = widget.booking.copyWith(
          paymentMethod: _selectedMethod,
        );
        Navigator.pushReplacementNamed(
          context,
          '/payment_success',
          arguments: completedBooking,
        );
      } else if (status == 'refunding' || status == 'refunded') {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('payment.refundNotice'))),
        );
      } else if (status == null ||
          status == 'pending' ||
          status == 'processing' ||
          status == 'unverified') {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('payment.confirming'))),
        );
      } else {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(context.tr('payment.failed'))));
      }
    } catch (e) {
      if (!mounted) return;
      final isNetwork = NetworkErrorMapper.isNetworkFailure(e);
      showRetrySnackBar(
        context,
        message: NetworkErrorMapper.localize(
          e,
          tr: context.tr,
          fallbackKey: 'error.generic',
        ),
        onRetry: isNetwork ? _handleConfirmPayment : null,
      );
    } finally {
      if (mounted) setState(() => _isProcessing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            const BrandedHeader(
              child: PageHeader(titleKey: 'payment.service.title'),
            ),
            const ShipmentStepper(currentStep: ShipmentFlowStep.payment),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 18,
                  vertical: 18,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      '${context.tr('payment.completeBookingFor')} ${widget.booking.id}',
                      style: TextStyle(
                        color: appColors.secondaryText,
                        fontSize: 14,
                      ),
                    ),
                    const SizedBox(height: 24),
                    Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: appColors.surface,
                        borderRadius: BorderRadius.circular(24),
                        boxShadow: const [
                          BoxShadow(
                            color: Color.fromRGBO(0, 0, 0, 0.04),
                            blurRadius: 20,
                            offset: Offset(0, 10),
                          ),
                        ],
                      ),
                      child: Column(
                        children: [
                          _buildPriceRow(
                            context.tr('payment.subtotal'),
                            widget.booking.subtotal,
                          ),
                          const SizedBox(height: 16),
                          _buildPriceRow(
                            context.tr('payment.taxes'),
                            widget.booking.taxes,
                          ),
                          const SizedBox(height: 16),
                          const Divider(
                            color: Color(0xFFE6ECEC),
                            thickness: 1.2,
                          ),
                          const SizedBox(height: 16),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                context.tr('payment.total'),
                                style: TextStyle(
                                  color: appColors.primaryText,
                                  fontSize: 16,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                widget.booking.total,
                                style: TextStyle(
                                  color: appColors.primaryAction,
                                  fontSize: 18,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 28),
                    Text(
                      context.tr('payment.selectMethod'),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 16),
                    _buildPaymentOption(
                      context,
                      method: PaymentMethod.mobileMoney,
                      title: context.tr('payment.method.mobile'),
                      subtitle: _selectedMobileProvider,
                      icon: Icons.smartphone,
                      onTap: () async {
                        await _showMobileMoneyProviderPicker();
                      },
                    ),
                    const SizedBox(height: 14),
                    _buildPaymentOption(
                      context,
                      method: PaymentMethod.bank,
                      title: context.tr('payment.method.bank'),
                      subtitle: context.tr('payment.method.bank.desc'),
                      icon: Icons.account_balance,
                      onTap: () {
                        setState(() => _selectedMethod = PaymentMethod.bank);
                      },
                    ),
                    const SizedBox(height: 14),
                    _buildPaymentOption(
                      context,
                      method: PaymentMethod.cash,
                      title: context.tr('payment.method.cash'),
                      subtitle: context.tr('payment.method.cash.desc'),
                      icon: Icons.money,
                      onTap: () {
                        setState(() => _selectedMethod = PaymentMethod.cash);
                      },
                    ),
                    const SizedBox(height: 28),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          Icons.lock_outline,
                          color: appColors.accent,
                          size: 18,
                        ),
                        const SizedBox(width: 8),
                        Text(
                          context.tr('payment.secureEncrypted'),
                          style: TextStyle(
                            color: appColors.secondaryText,
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            letterSpacing: 1.2,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 40),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
              child: ElevatedButton(
                onPressed: _isProcessing ? null : _handleConfirmPayment,
                style: ElevatedButton.styleFrom(
                  backgroundColor: appColors.primaryAction,
                  padding: const EdgeInsets.symmetric(vertical: 18),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(18),
                  ),
                ),
                child: _isProcessing
                    ? const SizedBox(
                        width: 24,
                        height: 24,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : Text(
                        context.tr('payment.confirm'),
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPriceRow(String label, String value, {bool showInfo = false}) {
    final appColors = context.appColors;
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          children: [
            Text(
              label,
              style: TextStyle(color: appColors.secondaryText, fontSize: 14),
            ),
            if (showInfo) ...[
              const SizedBox(width: 6),
              Icon(Icons.info_outline, size: 16, color: appColors.accent),
            ],
          ],
        ),
        Text(
          value,
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    );
  }

  Widget _buildPaymentOption(
    BuildContext context, {
    required PaymentMethod method,
    required String title,
    required String subtitle,
    required IconData icon,
    required VoidCallback onTap,
  }) {
    final selected = _selectedMethod == method;
    final appColors = context.appColors;
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: selected ? appColors.surfaceVariant : appColors.surface,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(
            color: selected ? appColors.accent : appColors.outline,
            width: selected ? 2 : 1.3,
          ),
          boxShadow: selected
              ? [
                  const BoxShadow(
                    color: Color.fromRGBO(16, 80, 182, 0.08),
                    blurRadius: 16,
                    offset: Offset(0, 10),
                  ),
                ]
              : null,
        ),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: appColors.surfaceVariant,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Icon(icon, color: appColors.accent),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 13,
                    ),
                  ),
                ],
              ),
            ),
            Container(
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: selected ? appColors.accent : appColors.outline,
                  width: 2,
                ),
              ),
              child: Padding(
                padding: const EdgeInsets.all(4),
                child: Icon(
                  selected
                      ? Icons.radio_button_checked
                      : Icons.radio_button_off,
                  color: selected ? appColors.accent : appColors.outline,
                  size: 20,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
