enum ShipmentFlowStep {
  requestDetails('Request', 'stepper.request'),
  priceEstimation('Price', 'stepper.price'),
  payment('Payment', 'stepper.payment'),
  scheduled('Scheduled', 'stepper.scheduled'),
  searchingDriver('Searching', 'stepper.searching'),
  transit('Transit', 'stepper.transit'),
  rating('Rating', 'stepper.rating');

  final String label;
  final String titleKey;

  const ShipmentFlowStep(this.label, this.titleKey);
}
